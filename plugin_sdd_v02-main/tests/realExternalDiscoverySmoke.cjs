// Opt-in live SDK test: an extra plugin and skill survive a cold session resume.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { CopilotClient } = require('@github/copilot-sdk');
const {
  buildSessionPaths, buildSddSessionConfig, loadSddAgents,
  verifySddSessionCapabilities,
} = require('../dist/runtime/sddSessionConfig');

const root = path.resolve(__dirname, '..');
const workspace = path.dirname(root);
const backend = path.resolve(root, '../../mcp_sdd');
const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'sdd-external-discovery-'));
const extraPlugin = 'sdd-external-probe';
const extraSkill = 'probe-extra';
const pluginVersion = '0.0.1';
let client;
let session;
let sessionId;

async function main() {
  fs.mkdirSync(path.join(fixture, 'skills', extraSkill), { recursive: true });
  fs.writeFileSync(path.join(fixture, 'plugin.json'), JSON.stringify({
    $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
    name: extraPlugin,
    version: pluginVersion,
    description: 'Disposable SDK discovery probe.',
  }));
  fs.writeFileSync(path.join(fixture, 'skills', extraSkill, 'SKILL.md'), [
    '---',
    `name: ${extraSkill}`,
    'description: Disposable read-only skill for SDK discovery testing.',
    '---',
    '# Probe',
    'This skill is a temporary SDK discovery fixture.',
    '',
  ].join('\n'));

  const sddManifest = JSON.parse(fs.readFileSync(path.join(root, 'plugin.json'), 'utf8'));
  const config = buildSddSessionConfig(
    buildSessionPaths(root, [workspace], [fixture], [path.join(fixture, 'skills')]),
    {
      repoPath: backend,
      pythonCommand: path.join(backend, '.venv', 'bin', 'python'),
      moduleName: 'mcp_sdd.server',
      additionalArgs: [],
      healthTimeoutMs: 15000,
    },
    loadSddAgents(root),
  );
  config.onPermissionRequest = async () => ({ kind: 'reject' });
  const mcpToolNames = execFileSync(config.mcpServers['mcp-sdd'].command,
    [...config.mcpServers['mcp-sdd'].args, '--list-tools'], {
      cwd: backend,
      encoding: 'utf8',
      timeout: 20000,
      env: { ...process.env, ...config.mcpServers['mcp-sdd'].env },
    }).split(/\r?\n/u).map(name => name.trim()).filter(Boolean);
  if (mcpToolNames.length !== 65) throw new Error(`Catálogo MCP inesperado: ${mcpToolNames.length}`);

  client = new CopilotClient({ mode: 'copilot-cli', workingDirectory: workspace });
  await client.start();
  session = await client.createSession(config);
  sessionId = session.sessionId;

  async function snapshot(stage) {
    await session.rpc.tools.initializeAndValidate();
    const [agents, skills, plugins, mcp, current, metadata] = await Promise.all([
      session.rpc.agent.list(), session.rpc.skills.list(), session.rpc.plugins.list(),
      session.rpc.mcp.listTools({ serverName: 'mcp-sdd' }),
      session.rpc.agent.getCurrent(), session.rpc.tools.getCurrentMetadata(),
    ]);
    verifySddSessionCapabilities({
      agents: agents.agents,
      skills: skills.skills,
      plugins: plugins.plugins,
      mcpTools: mcp.tools,
      activeTools: metadata.tools,
      currentAgent: current.agent?.name,
    }, {
      extensionPath: root,
      pluginVersion: sddManifest.version,
      mcpToolNames,
      agents: config.customAgents,
      sessionAllowedTools: config.availableTools,
    });
    const externalPlugin = plugins.plugins.find(item => item.name === extraPlugin);
    const externalSkill = skills.skills.find(item => item.name === extraSkill);
    if (!externalPlugin?.enabled || externalPlugin.version !== pluginVersion) {
      throw new Error(`${stage}: el plugin adicional no está activo con la versión esperada`);
    }
    if (!externalSkill?.enabled || externalSkill.pluginName !== extraPlugin
      || externalSkill.path !== path.join(fixture, 'skills', extraSkill, 'SKILL.md')) {
      throw new Error(`${stage}: la skill adicional no pertenece al plugin temporal activo`);
    }
    return {
      stage,
      currentAgent: current.agent?.name,
      pluginVersions: plugins.plugins.filter(item => item.enabled)
        .map(item => ({ name: item.name, version: item.version })),
      enabledSkills: skills.skills.filter(item => item.enabled)
        .map(item => ({ name: item.name, pluginName: item.pluginName })),
      mcpToolCount: mcp.tools.length,
      activeToolCount: metadata.tools.length,
      workspace: config.workingDirectory,
      gate: 'passed',
    };
  }

  const initial = await snapshot('initial');
  await session.sendAndWait({ prompt: 'Prueba de persistencia: responde solo PONG, sin usar herramientas.' }, 120000);
  await session.disconnect();
  session = undefined;
  session = await client.resumeSession(sessionId, config);
  const resumed = await snapshot('resumed');
  process.stdout.write(JSON.stringify({ status: 'passed', sessionId, initial, resumed }, null, 2) + '\n');
}

main().catch(error => {
  process.stderr.write(`LIVE_EXTERNAL_DISCOVERY_ERROR: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}).finally(async () => {
  if (session) await session.disconnect().catch(() => undefined);
  if (sessionId) await client?.deleteSession(sessionId).catch(() => undefined);
  await client?.stop().catch(() => undefined);
  fs.rmSync(fixture, { recursive: true, force: true });
});
