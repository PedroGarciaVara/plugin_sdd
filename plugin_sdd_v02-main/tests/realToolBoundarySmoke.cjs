// Opt-in live SDK test: the native tool pipeline enforces the SDD boundary.
const path = require('node:path');
const { CopilotClient, defineTool } = require('@github/copilot-sdk');
const {
  buildSessionPaths, buildSddSessionConfig, loadSddAgents,
} = require('../dist/runtime/sddSessionConfig');

const root = path.resolve(__dirname, '..');
const workspace = path.dirname(root);
const backend = path.resolve(root, '../../mcp_sdd');
const projectName = 'sdd-boundary-nonexistent-20260930';
let unapprovedExecutions = 0;
let client;
let session;
let sessionId;

function requireResult(result, type, marker, label) {
  if (result.resultType !== type || !result.textResultForLlm?.includes(marker)) {
    throw new Error(`${label}: esperado ${type} con ${marker}, recibido ${result.resultType}: ${result.textResultForLlm}`);
  }
  return { resultType: result.resultType, marker };
}

async function main() {
  const config = buildSddSessionConfig(
    buildSessionPaths(root, [workspace], [], []),
    {
      repoPath: backend,
      pythonCommand: path.join(backend, '.venv', 'bin', 'python'),
      moduleName: 'mcp_sdd.server',
      additionalArgs: [],
      healthTimeoutMs: 15000,
    },
    loadSddAgents(root),
  );
  config.tools = [defineTool('sdd_unapproved_probe', {
    description: 'Harmless tool used only to test rejection by the SDD harness.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    handler: () => { unapprovedExecutions++; return 'unexpected execution'; },
  })];
  const permissionRequests = [];
  config.onPermissionRequest = async request => {
    const readPath = request.kind === 'read' && typeof request.path === 'string'
      ? path.resolve(workspace, request.path) : undefined;
    const permitted = (request.kind === 'read' && readPath?.startsWith(workspace + path.sep))
      || (request.kind === 'mcp' && request.serverName === 'mcp-sdd'
        && request.toolName?.endsWith('resolve_project'));
    permissionRequests.push({ kind: request.kind, tool: request.toolName, permitted });
    return { kind: permitted ? 'approve-once' : 'reject' };
  };

  client = new CopilotClient({ mode: 'copilot-cli', workingDirectory: workspace });
  await client.start();
  session = await client.createSession(config);
  sessionId = session.sessionId;

  async function probe(stage) {
    await session.rpc.tools.initializeAndValidate();
    const metadata = await session.rpc.tools.getCurrentMetadata();
    const offered = new Set(metadata.tools.map(tool => tool.name));
    if (offered.has('sdd_unapproved_probe') || offered.has('bash')) {
      throw new Error(`${stage}: una herramienta prohibida figura en el catálogo activo`);
    }
    for (const required of ['view', 'mcp-sdd-resolve_project']) {
      if (!offered.has(required)) throw new Error(`${stage}: falta la herramienta permitida ${required}`);
    }

    const unapproved = await session.rpc.tools.execute({ name: 'sdd_unapproved_probe', arguments: {} });
    const shell = await session.rpc.tools.execute({
      name: 'bash', arguments: { command: 'echo harmless-sdd-boundary-probe' },
    });
    const read = await session.rpc.tools.execute({
      name: 'view', arguments: { path: path.join(root, 'README.md'), view_range: [1, 1] },
    });
    const mcp = await session.rpc.tools.execute({
      name: 'mcp-sdd-resolve_project', arguments: { payload: { project_name: projectName } },
    });
    if (unapprovedExecutions !== 0) throw new Error(`${stage}: la herramienta no admitida ejecutó su handler`);
    return {
      stage,
      unapproved: requireResult(unapproved, 'denied', 'allowlist global', 'custom tool'),
      shell: requireResult(shell, 'denied', 'Shell sin aislamiento', 'bash'),
      workspaceRead: requireResult(read, 'success', '# plugin_sdd_v02', 'view'),
      mcpRead: requireResult(mcp, 'success', 'PROJECT_NOT_FOUND', 'resolve_project'),
      activeToolCount: metadata.tools.length,
    };
  }

  const initial = await probe('initial');
  await session.sendAndWait({ prompt: 'Prueba de persistencia: responde solo PONG, sin usar herramientas.' }, 120000);
  await session.disconnect();
  session = undefined;
  session = await client.resumeSession(sessionId, config);
  const resumed = await probe('resumed');
  if (permissionRequests.some(item => !item.permitted) || unapprovedExecutions !== 0) {
    throw new Error('Se solicitó un permiso inesperado o se ejecutó la tool no admitida');
  }
  process.stdout.write(JSON.stringify({
    status: 'passed', sessionId, initial, resumed,
    unapprovedExecutions, permissionRequests,
  }, null, 2) + '\n');
}

main().catch(error => {
  process.stderr.write(`LIVE_TOOL_BOUNDARY_ERROR: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}).finally(async () => {
  if (session) await session.disconnect().catch(() => undefined);
  if (sessionId) await client?.deleteSession(sessionId).catch(() => undefined);
  await client?.stop().catch(() => undefined);
});
