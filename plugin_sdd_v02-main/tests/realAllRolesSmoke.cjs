// Opt-in live Copilot SDK smoke test. Run with Node 22 from the extension root.
// Creates a fresh session and permits only workspace reads and MCP resolve_project.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { CopilotClient } = require('@github/copilot-sdk');
const {
  REQUIRED_AGENTS,
  REQUIRED_SKILL,
  buildSessionPaths,
  buildSddSessionConfig,
  loadSddAgents,
  verifySddSessionCapabilities,
} = require('../dist/runtime/sddSessionConfig');

const PLUGIN_NAME = 'plugin-sdd-v02';
const TARGET_AGENTS = ['sdd-task-plan', 'execute-agent'];
const EXPECTED_TOOLS = ['view', 'mcp-sdd-resolve_project'];
const SEND_TIMEOUT_MS = 120000;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function captureEvent(event, stage) {
  if (!event.type.startsWith('subagent.') && !event.type.startsWith('tool.execution_')) return undefined;
  return {
    stage,
    event: event.type,
    agent: event.data.agentName,
    agentId: event.agentId,
    tool: event.data.toolName ?? event.data.name,
    mcpServer: event.data.mcpServerName,
    mcpTool: event.data.mcpToolName,
    success: event.data.success,
    callId: event.data.toolCallId,
    parentToolCallId: event.data.parentToolCallId,
    resultText: event.type === 'tool.execution_complete'
      ? JSON.stringify(event.data.result ?? event.data.error ?? '').slice(0, 3000) : undefined,
  };
}

function verifyDelegation(events, stage, agentName) {
  const started = events.find(item => item.stage === stage
    && item.event === 'subagent.started' && item.agent === agentName);
  const completed = events.find(item => item.stage === stage
    && item.event === 'subagent.completed' && item.agent === agentName);
  assert(started && completed, `${stage}: no se observaron subagent.started y subagent.completed para ${agentName}.`);
  assert(started.agentId && completed.agentId === started.agentId,
    `${stage}: los eventos de ciclo de vida no comparten agentId para ${agentName}.`);
  assert(!completed.cancelled, `${stage}: ${agentName} terminó cancelado.`);

  const startIndex = events.indexOf(started);
  const endIndex = events.indexOf(completed);
  const toolStarts = events.filter((item, index) => item.stage === stage
    && item.event === 'tool.execution_start' && index > startIndex && index < endIndex);
  const toolEvidence = {};
  for (const expectedName of EXPECTED_TOOLS) {
    const call = toolStarts.find(item => expectedName === 'view'
      ? item.tool === 'view'
      : item.tool === 'mcp-sdd-resolve_project'
        || (item.mcpServer === 'mcp-sdd' && item.mcpTool === 'resolve_project'));
    assert(call, `${stage}: ${agentName} no llamó a ${expectedName} durante su delegación.`);
    assert(call.agentId === started.agentId,
      `${stage}: ${expectedName} no tiene agentId correlacionado con ${agentName}.`);
    const result = events.find(item => item.stage === stage
      && item.event === 'tool.execution_complete' && item.callId === call.callId);
    assert(result?.success === true, `${stage}: ${expectedName} no terminó correctamente.`);
    assert(result.agentId === started.agentId,
      `${stage}: la finalización de ${expectedName} no tiene agentId correlacionado con ${agentName}.`);
    if (started.callId && call.parentToolCallId) {
      assert(call.parentToolCallId === started.callId,
        `${stage}: ${expectedName} no está enlazada al tool call que lanzó ${agentName}.`);
    }
    if (expectedName === 'mcp-sdd-resolve_project') {
      assert(result.resultText?.includes('PROJECT_NOT_FOUND'),
        `${stage}: resolve_project no devolvió PROJECT_NOT_FOUND en el evento SDK.`);
    }
    toolEvidence[expectedName] = {
      callId: call.callId,
      agentId: call.agentId,
      parentToolCallId: call.parentToolCallId ?? null,
    };
  }
  return { agent: agentName, agentId: started.agentId, tools: toolEvidence };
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
  assert(mcpToolNames.length > 0, 'MCP-SDD --list-tools no devolvió catálogo.');

  const observations = [];
  const permissionRequests = [];
  let stage = 'catalog';
  config.onPermissionRequest = async request => {
    const readPath = request.kind === 'read' && typeof request.path === 'string'
      ? path.resolve(workspacePath, request.path) : undefined;
    const permitted = (request.kind === 'read' && readPath?.startsWith(workspacePath + path.sep))
      || (request.kind === 'mcp' && request.serverName === 'mcp-sdd'
        && request.toolName?.endsWith('resolve_project'));
    permissionRequests.push({ stage, kind: request.kind, tool: request.toolName,
      server: request.serverName, permitted });
    return { kind: permitted ? 'approve-once' : 'reject' };
  };

  const client = new CopilotClient({ mode: 'copilot-cli', workingDirectory: workspacePath });
  let session;
  let sessionId;
  try {
    await client.start();
    session = await client.createSession(config);
    sessionId = session.sessionId;

    async function verifySessionCapabilities() {
      await session.rpc.tools.initializeAndValidate();
      const [agentList, skillList, mcpList, pluginList, current, toolMetadata] = await Promise.all([
        session.rpc.agent.list(),
        session.rpc.skills.list(),
        session.rpc.mcp.listTools({ serverName: 'mcp-sdd' }),
        session.rpc.plugins.list(),
        session.rpc.agent.getCurrent(),
        session.rpc.tools.getCurrentMetadata(),
      ]);
      verifySddSessionCapabilities({
        agents: agentList.agents,
        skills: skillList.skills,
        plugins: pluginList.plugins,
        mcpTools: mcpList.tools,
        activeTools: toolMetadata.tools,
        currentAgent: current.agent?.name,
      }, {
        extensionPath,
        pluginVersion: manifest.version,
        mcpToolNames,
        agents: config.customAgents,
        sessionAllowedTools: config.availableTools,
      });
      const enabledPlugin = pluginList.plugins.find(plugin => plugin.name === PLUGIN_NAME && plugin.enabled);
      const enabledSkill = skillList.skills.find(skill => skill.name === REQUIRED_SKILL && skill.enabled);
      const summary = {
        currentAgent: current.agent?.name ?? null,
        agents: agentList.agents.map(agent => agent.name),
        plugin: enabledPlugin ? { name: enabledPlugin.name, version: enabledPlugin.version } : null,
        skill: enabledSkill ? { name: enabledSkill.name, pluginName: enabledSkill.pluginName } : null,
        mcpToolCount: mcpList.tools.length,
        activeToolCount: toolMetadata.tools?.length ?? null,
        sessionAllowedToolCount: config.availableTools.length,
        gate: 'passed',
      };
      assert(REQUIRED_AGENTS.every(name => summary.agents.includes(name)),
        'El catálogo no contiene todos los agentes SDD requeridos.');
      assert(summary.currentAgent === REQUIRED_AGENTS[0], 'No quedó seleccionado el coordinador SDD.');
      assert(summary.plugin?.version === manifest.version, 'La versión activa del plugin no coincide con plugin.json.');
      observations.push({ event: 'capability-gate', ...summary });
    }

    await verifySessionCapabilities();
    const observe = event => {
      const item = captureEvent(event, stage);
      if (item) observations.push(item);
    };
    session.on(observe);

    async function delegateReadOnly(agentName, projectName) {
      stage = agentName;
      const prompt = [
        `Prueba SDK de solo lectura. Delega exactamente una tarea al subagente ${agentName}.`,
        `Ese subagente debe leer el encabezado de plugin_sdd_v02-main/README.md y llamar él mismo a mcp-sdd resolve_project`,
        `con project_name="${projectName}". El resultado PROJECT_NOT_FOUND es esperado y prueba que la llamada real ocurrió.`,
        'No ejecutes esas herramientas en el agente coordinador. No crees ni escribas requisitos, tareas, código, archivos o datos.',
        'No uses shell ni solicites aprobaciones humanas. Resume brevemente la evidencia real del subagente.',
      ].join(' ');
      const response = await session.sendAndWait({ prompt }, SEND_TIMEOUT_MS);
      const evidence = verifyDelegation(observations, stage, agentName);
      return { ...evidence, response: response?.data.content?.slice(0, 300) ?? null };
    }

    const delegations = [];
    delegations.push(await delegateReadOnly('sdd-task-plan', 'sdd-smoke-task-plan-inexistente-20260930'));
    delegations.push(await delegateReadOnly('execute-agent', 'sdd-smoke-execute-inexistente-20260930'));

    assert(permissionRequests.every(request => request.permitted),
      'Se solicitó acceso fuera de lecturas workspace o resolve_project; la solicitud fue rechazada.');
    assert(!observations.some(item => item.event === 'tool.execution_start'
      && /shell|terminal|exec|edit|mcp-sdd-(?!resolve_project)/i.test(item.tool ?? '')),
    'Se observó el inicio de una herramienta de shell, escritura o MCP distinta de resolve_project.');

    process.stdout.write(JSON.stringify({
      status: 'passed',
      sessionId,
      manifest: { name: manifest.name, version: manifest.version },
      catalog: observations.find(item => item.event === 'capability-gate'),
      delegations,
      permissions: { count: permissionRequests.length, allReadOnly: true },
      attribution: 'agentId del subagente coincide con cada tool.execution_start y tool.execution_complete.',
    }, null, 2) + '\n');
  } finally {
    if (session) await session.disconnect().catch(() => undefined);
    if (sessionId) await client.deleteSession(sessionId).catch(() => undefined);
    await client.stop().catch(() => undefined);
  }
}

main().catch(error => {
  process.stderr.write(`LIVE_ALL_ROLES_SMOKE_ERROR: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
