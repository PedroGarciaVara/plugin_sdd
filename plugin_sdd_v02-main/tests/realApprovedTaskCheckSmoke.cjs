// Opt-in live test against a disposable PostgreSQL database seeded by seedApprovedCheckFixture.py.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { CopilotClient } = require('@github/copilot-sdk');
const {
  buildSessionPaths, buildSddSessionConfig, environmentForAgentRuntime, loadSddAgents,
} = require('../dist/runtime/sddSessionConfig');
const { IsolatedCheckBroker, defineIsolatedCheckTool } = require('../dist/runtime/isolatedCheckBroker');

const root = path.resolve(__dirname, '..');
const workspace = path.dirname(root);
const backend = path.resolve(root, '../../mcp_sdd');
const resultPath = process.env.SDD_CHECK_EVIDENCE_PATH || '/tmp/plugin_sdd_approved_check_sdk_20260930.json';
const url = process.env.MCP_SDD_TEST_DATABASE_URL;
const fixturePath = process.argv[2];
let client;
let session;
let sessionId;
let receiptDirectory;

async function main() {
  if (!url || !/\/mcp_sdd_test_[a-z0-9_]+$/i.test(url) || !fixturePath) {
    throw new Error('Use MCP_SDD_TEST_DATABASE_URL for a disposable mcp_sdd_test_* DB and pass a fixture JSON path.');
  }
  const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
  if (fixture.workspace !== workspace) throw new Error('Fixture workspace differs from the opened root.');
  receiptDirectory = await fsp.mkdtemp(path.join(os.tmpdir(), 'sdd-approved-check-'));
  const checks = [{ id: 'probe', argv: ['/usr/bin/python3', '-c', 'print("SDD_APPROVED_TASK_CHECK_OK")'], timeoutMs: 5000 }];
  const broker = new IsolatedCheckBroker(workspace, receiptDirectory, checks);
  const agents = loadSddAgents(root, undefined, [], true);
  const config = buildSddSessionConfig(buildSessionPaths(root, [workspace], [], []), {
    repoPath: backend, pythonCommand: path.join(backend, '.venv', 'bin', 'python'),
    moduleName: 'mcp_sdd.server', additionalArgs: [], healthTimeoutMs: 15000,
  }, agents);
  config.tools = [defineIsolatedCheckTool(broker, checks)];
  const permissions = [];
  config.onPermissionRequest = async request => {
    const readPath = request.kind === 'read' && typeof request.path === 'string'
      ? path.resolve(workspace, request.path) : undefined;
    const permitted = (request.kind === 'mcp' && request.serverName === 'mcp-sdd')
      || (request.kind === 'read' && (readPath === workspace || readPath?.startsWith(workspace + path.sep)));
    permissions.push({ kind: request.kind, serverName: request.serverName,
      toolName: request.toolName, readPath, permitted });
    return { kind: permitted ? 'approve-once' : 'reject' };
  };
  const env = environmentForAgentRuntime({ ...process.env, DATABASE_URL: url });
  client = new CopilotClient({ mode: 'copilot-cli', workingDirectory: workspace, env });
  const events = [];
  let responseText;
  let errorMessage;
  try {
    await client.start();
    session = await client.createSession(config);
    sessionId = session.sessionId;
    await session.rpc.tools.initializeAndValidate();
    session.on(event => {
      if (event.type.startsWith('subagent.') || event.type.startsWith('tool.execution_')) {
        events.push({ type: event.type, agent: event.data.agentName, agentId: event.agentId,
          tool: event.data.toolName ?? event.data.name, callId: event.data.toolCallId,
          success: event.data.success, result: event.type === 'tool.execution_complete'
            ? JSON.stringify(event.data.result ?? event.data.error ?? '').slice(0, 1000) : undefined });
      }
    });
    const prompt = `Prueba de tarea SDD aprobada en base descartable. Proyecto ${fixture.project_name}, cambio ${fixture.change_id}, tarea ${fixture.task_key} (${fixture.task_id}). Delega con task al execute-agent. Debe leer la tarea y el plan en MCP-SDD, comprobar que el plan está aprobado, ejecutar exactamente una vez sdd_execute_check con check_id="probe" y task_id="${fixture.task_id}", y devolver el runId y outcome observados. La tarea no requiere editar archivos; no edites. Puedes usar MCP-SDD solo contra este proyecto de prueba. No solicites ni simules validación final humana.`;
    const response = await session.sendAndWait({ prompt }, 120000);
    responseText = response?.data.content;
    const files = (await fsp.readdir(receiptDirectory)).filter(name => name.endsWith('.json'));
    const receipts = await Promise.all(files.map(name => broker.get(name.slice(0, -5))));
    const receipt = receipts.find(item => item.taskId === fixture.task_id && item.outcome === 'passed'
      && item.stdout.includes('SDD_APPROVED_TASK_CHECK_OK'));
    const child = events.find(item => item.type === 'subagent.started' && item.agent === 'execute-agent');
    const toolStart = events.find(item => item.type === 'tool.execution_start'
      && item.agentId === child?.agentId && item.tool === 'sdd_execute_check');
    const toolEnd = events.find(item => item.type === 'tool.execution_complete'
      && item.agentId === child?.agentId && item.callId === toolStart?.callId && item.success);
    if (!receipt || !child || !toolStart || !toolEnd) {
      throw new Error(`Approved execute-agent did not produce a correlated check receipt: ${JSON.stringify({ receipts, child, toolStart, toolEnd })}`);
    }
    await fsp.writeFile(resultPath, JSON.stringify({ status: 'passed', fixture, sessionId,
      receipt, events, permissions, responseText }, null, 2));
    process.stdout.write(`APPROVED_CHECK_PASSED runId=${receipt.runId}\n`);
  } catch (error) {
    errorMessage = error instanceof Error ? error.message : String(error);
    await fsp.writeFile(resultPath, JSON.stringify({ status: 'failed', fixture, sessionId,
      events, permissions, responseText, errorMessage }, null, 2));
    throw error;
  } finally {
    if (session) await session.disconnect().catch(() => undefined);
    if (sessionId) await client?.deleteSession(sessionId).catch(() => undefined);
    await client?.stop().catch(() => undefined);
    if (receiptDirectory) await fsp.rm(receiptDirectory, { recursive: true, force: true });
  }
}

main().catch(error => {
  process.stderr.write(`APPROVED_CHECK_ERROR: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
