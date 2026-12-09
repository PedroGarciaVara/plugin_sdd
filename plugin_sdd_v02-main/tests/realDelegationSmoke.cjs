// Opt-in live Copilot SDK smoke test. Run with Node 22 from the extension root.
// This script grants only workspace reads and one read-only MCP tool.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { CopilotClient } = require('@github/copilot-sdk');
const {
  buildSessionPaths,
  buildSddSessionConfig,
  loadSddAgents,
  verifySddSessionCapabilities,
} = require('../dist/runtime/sddSessionConfig');

const PROJECT_NAME = 'sdd-smoke-project-inexistente-20260929';
const AGENT_NAME = 'sdd-requirements';
const PLUGIN_NAME = 'plugin-sdd-v02';
const EXPECTED_TOOLS = ['view', 'mcp-sdd-resolve_project'];
const SEND_TIMEOUT_MS = 120000;

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function delegatedEvidence(events, stage) {
  const started = events.find(event => event.stage === stage
    && event.event === 'subagent.started' && event.agent === AGENT_NAME);
  const completed = events.find(event => event.stage === stage
    && event.event === 'subagent.completed' && event.agent === AGENT_NAME);
  requireCondition(started && completed, `${stage}: no se observó inicio y fin de ${AGENT_NAME}.`);

  const inWindow = events.filter(event => event.stage === stage
    && event.event === 'tool.execution_start'
    && events.indexOf(event) > events.indexOf(started)
    && events.indexOf(event) < events.indexOf(completed));
  const evidence = {};
  for (const name of EXPECTED_TOOLS) {
    const start = inWindow.find(event => event.tool === name);
    requireCondition(start, `${stage}: ${name} no se observó durante la delegación.`);
    const end = events.find(event => event.stage === stage
      && event.event === 'tool.execution_complete' && event.callId === start.callId);
    requireCondition(end?.success === true, `${stage}: ${name} no terminó correctamente.`);
    const agentId = started.agentId;
    const correlated = typeof agentId === 'string' && start.agentId === agentId
      && end.agentId === agentId;
    evidence[name] = {
      callId: start.callId,
      attribution: correlated ? 'agentId-correlated' : 'observed-during-subagent-window',
      ...(start.agentId ? { eventAgentId: start.agentId } : {}),
      ...(start.parentToolCallId ? { parentToolCallId: start.parentToolCallId } : {}),
    };
  }
  return { agentId: started.agentId ?? null, tools: evidence };
}

function requireProjectNotFound(events, stage, callId) {
  const completion = events.find(event => event.stage === stage
    && event.event === 'tool.execution_complete' && event.callId === callId);
  requireCondition(completion?.resultText?.includes('PROJECT_NOT_FOUND'),
    `${stage}: la respuesta observada de resolve_project no contiene PROJECT_NOT_FOUND.`);
}

async function main() {
  const extensionPath = path.resolve(__dirname, '..');
  const workspacePath = path.resolve(extensionPath, '..');
  const backendPath = path.resolve(extensionPath, '..', '..', 'mcp_sdd');
  const manifest = JSON.parse(fs.readFileSync(path.join(extensionPath, 'plugin.json'), 'utf8'));
  const paths = buildSessionPaths(extensionPath, [workspacePath], [], []);
  const agents = loadSddAgents(extensionPath);
  const config = buildSddSessionConfig(paths, {
    repoPath: backendPath,
    pythonCommand: path.join(backendPath, '.venv', 'bin', 'python'),
    moduleName: 'mcp_sdd.server',
    additionalArgs: [],
    healthTimeoutMs: 15000,
  }, agents);
  const mcpToolNames = execFileSync(config.mcpServers['mcp-sdd'].command,
    [...config.mcpServers['mcp-sdd'].args, '--list-tools'], {
      cwd: backendPath,
      encoding: 'utf8',
      timeout: 20000,
      env: { ...process.env, ...config.mcpServers['mcp-sdd'].env },
      windowsHide: true,
    }).split(/\r?\n/u).map(name => name.trim()).filter(Boolean);
  requireCondition(mcpToolNames.length > 0, 'MCP-SDD --list-tools no devolvió catálogo.');
  const observations = [];
  let currentStage = 'initial-delegation';
  config.onPermissionRequest = async (request) => {
    const readPath = request.kind === 'read' && typeof request.path === 'string'
      ? path.resolve(workspacePath, request.path) : undefined;
    const permitted = (request.kind === 'read' && readPath?.startsWith(workspacePath + path.sep))
      || (request.kind === 'mcp' && request.serverName === 'mcp-sdd'
        && request.toolName?.endsWith('resolve_project'));
    observations.push({ stage: currentStage, event: 'permission', kind: request.kind,
      tool: request.toolName, server: request.serverName, path: readPath, permitted });
    return { kind: permitted ? 'approve-once' : 'reject' };
  };

  const client = new CopilotClient({ mode: 'copilot-cli', workingDirectory: workspacePath });
  let session;
  let sessionId;
  try {
    await client.start();
    session = await client.createSession(config);
    sessionId = session.sessionId;

    async function snapshot(stage) {
      await session.rpc.tools.initializeAndValidate();
      const [agentList, mcpList, plugins, skills, current, toolMetadata] = await Promise.all([
        session.rpc.agent.list(),
        session.rpc.mcp.listTools({ serverName: 'mcp-sdd' }),
        session.rpc.plugins.list(),
        session.rpc.skills.list(),
        session.rpc.agent.getCurrent(),
        session.rpc.tools.getCurrentMetadata(),
      ]);
      const plugin = plugins.plugins.find(item => item.name === manifest.name);
      const capabilitySnapshot = {
        agents: agentList.agents,
        skills: skills.skills,
        plugins: plugins.plugins,
        mcpTools: mcpList.tools,
        activeTools: toolMetadata.tools,
        currentAgent: current.agent?.name,
      };
      try {
        verifySddSessionCapabilities(capabilitySnapshot, {
          extensionPath,
          pluginVersion: manifest.version,
          mcpToolNames,
          agents: config.customAgents,
          sessionAllowedTools: config.availableTools,
        });
      } catch (error) {
        const unexpected = (toolMetadata.tools ?? [])
          .filter(tool => !config.availableTools.includes(tool.name))
          .map(tool => ({ name: tool.name, namespacedName: tool.namespacedName,
            mcpServerName: tool.mcpServerName, title: tool.title,
            description: tool.description?.slice(0, 120) }));
        throw new Error(`${stage}: ${error.message}; unexpected=${JSON.stringify(unexpected)}; agent=${current.agent?.name}`);
      }
      const result = {
        stage,
        agents: agentList.agents.map(agent => agent.name),
        mcpToolCount: mcpList.tools.length,
        resolveProjectAvailable: mcpList.tools.some(tool => tool.name.endsWith('resolve_project')),
        currentAgent: current.agent?.name ?? null,
        activeToolCount: toolMetadata.tools?.length ?? null,
        sessionAllowedToolCount: config.availableTools.length,
        roleToolCount: new Set(config.customAgents.flatMap(agent => agent.tools ?? [])).size,
        capabilityGate: 'passed',
        plugin: plugin ? { name: plugin.name, version: plugin.version ?? null, enabled: plugin.enabled } : null,
        enabledSkills: skills.skills.filter(skill => skill.enabled).map(skill => skill.name),
      };
      observations.push({ event: 'catalog', ...result });
      requireCondition(result.agents.includes(AGENT_NAME), `${stage}: falta el agente ${AGENT_NAME}.`);
      requireCondition(result.resolveProjectAvailable,
        `${stage}: falta la tool resolve_project de mcp-sdd.`);
      requireCondition(result.plugin?.enabled === true && result.plugin.version === manifest.version,
        `${stage}: ${PLUGIN_NAME} no está activo con versión ${manifest.version} (observado: ${JSON.stringify(result.plugin)}).`);
      requireCondition(result.enabledSkills.includes('sdd-session'), `${stage}: falta la skill activa sdd-session.`);
      return result;
    }

    function observe(stage) {
      return event => {
        if (event.type.startsWith('subagent.') || event.type.startsWith('tool.execution_')) {
          observations.push({ stage, event: event.type, agent: event.data.agentName,
            agentId: event.agentId,
            tool: event.data.toolName ?? event.data.name,
            mcpServer: event.data.mcpServerName,
            mcpTool: event.data.mcpToolName,
            success: event.data.success,
            callId: event.data.toolCallId,
            parentToolCallId: event.data.parentToolCallId,
            resultText: event.type === 'tool.execution_complete'
              ? JSON.stringify(event.data.result ?? event.data.error ?? '').slice(0, 3000) : undefined,
          });
        }
      };
    }

    await snapshot('initial');
    session.on(observe('initial-delegation'));
    const prompt = (stage) => [
      `Integración estrictamente de solo lectura (${stage}). Delega una sola tarea a ${AGENT_NAME}.`,
      `El subagente debe leer plugin_sdd_v02-main/README.md, concretamente su encabezado, y llamar por sí mismo a la herramienta MCP mcp-sdd resolve_project`,
      `con project_name="${PROJECT_NAME}". El resultado de aplicación PROJECT_NOT_FOUND es el esperado.`,
      'No ejecutes tú esas dos herramientas en el agente padre. Responde con evidencia breve de lo que hizo el subagente.',
      'No uses shell, herramientas de escritura, aprobaciones, ni crees o modifiques archivos o datos.',
    ].join(' ');

    const firstResponse = await session.sendAndWait({ prompt: prompt('antes de reanudar') }, SEND_TIMEOUT_MS);
    const firstDelegation = delegatedEvidence(observations, 'initial-delegation');
    requireProjectNotFound(observations, 'initial-delegation',
      firstDelegation.tools['mcp-sdd-resolve_project'].callId);

    await session.disconnect();
    session = undefined;
    currentStage = 'resumed-delegation';
    session = await client.resumeSession(sessionId, config);
    await snapshot('resumed');
    session.on(observe('resumed-delegation'));
    const secondResponse = await session.sendAndWait({ prompt: prompt('después de resumeSession') }, SEND_TIMEOUT_MS);
    const secondDelegation = delegatedEvidence(observations, 'resumed-delegation');
    requireProjectNotFound(observations, 'resumed-delegation',
      secondDelegation.tools['mcp-sdd-resolve_project'].callId);
    requireCondition(observations.filter(item => item.event === 'permission').every(item => item.permitted),
      'Se solicitó una operación fuera de las lecturas de workspace o resolve_project permitidos.');
    requireCondition(!observations.some(item => item.event === 'tool.execution_start'
      && /shell|terminal|exec/i.test(item.tool ?? '')),
    'Se observó el inicio de una herramienta de shell/terminal, prohibida por este smoke.');

    const result = {
      status: 'passed',
      sessionId,
      manifest: { name: manifest.name, version: manifest.version },
      sessions: observations.filter(item => item.event === 'catalog'),
      delegations: { initial: firstDelegation, afterResume: secondDelegation },
      parentToolCalls: observations.filter(item => item.event === 'tool.execution_start'
        && !item.agentId).map(item => ({ stage: item.stage, tool: item.tool, callId: item.callId })),
      responses: {
        initial: firstResponse.data.content.slice(0, 700),
        afterResume: secondResponse.data.content.slice(0, 700),
      },
      attributionLimit: 'Solo agentId idéntico en inicio/fin se considera correlación de agente; en su ausencia, la evidencia es temporal durante la ventana subagente.',
    };
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } finally {
    if (session) await session.disconnect().catch(() => undefined);
    if (sessionId) await client.deleteSession(sessionId).catch(() => undefined);
    await client.stop().catch(() => undefined);
  }
}

main().catch(error => {
  process.stderr.write(`LIVE_SMOKE_ERROR: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
