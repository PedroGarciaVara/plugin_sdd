// Opt-in live SDK test. Requires a signed-in Copilot CLI, Node 22, MCP-SDD and Bubblewrap.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { CopilotClient } = require('@github/copilot-sdk');
const { buildSessionPaths, buildSddSessionConfig, loadSddAgents } = require('../dist/runtime/sddSessionConfig');
const { IsolatedCheckBroker, defineIsolatedCheckTool } = require('../dist/runtime/isolatedCheckBroker');

const root = path.resolve(__dirname, '..');
const workspace = path.dirname(root);
const backend = path.resolve(root, '../../mcp_sdd');
const evidence = [];
let client;
let session;
let sessionId;
let receiptDirectory;

async function main() {
  receiptDirectory = await fsp.mkdtemp(path.join(os.tmpdir(), 'sdd-live-check-'));
  const checks = [{ id: 'probe', argv: ['/usr/bin/python3', '-c', 'print("SDD_ISOLATED_CHECK_OK")'], timeoutMs: 5000 }];
  const broker = new IsolatedCheckBroker(workspace, receiptDirectory, checks);
  const agents = loadSddAgents(root, undefined, [], true);
  agents.push({ name: 'isolated-check-probe', description: 'Verifies custom-tool delivery to a delegated child agent.',
    prompt: 'You are a diagnostic child agent. Immediately call sdd_execute_check with the requested check_id and task_id. Do not use any other tool. Report the exact observed outcome.',
    tools: ['sdd_execute_check'], skills: [] });
  const config = buildSddSessionConfig(buildSessionPaths(root, [workspace], [], []), {
    repoPath: backend,
    pythonCommand: path.join(backend, '.venv', 'bin', 'python'),
    moduleName: 'mcp_sdd.server', additionalArgs: [], healthTimeoutMs: 15000,
  }, agents);
  config.tools = [defineIsolatedCheckTool(broker, checks)];
  config.onPermissionRequest = async () => ({ kind: 'reject' });
  client = new CopilotClient({ mode: 'copilot-cli', workingDirectory: workspace });
  await client.start();
  session = await client.createSession(config);
  sessionId = session.sessionId;
  async function stage(label) {
    await session.rpc.tools.initializeAndValidate();
    const agents = (await session.rpc.agent.list()).agents;
    const onlyExecutor = agents.filter(agent => agent.tools?.includes('sdd_execute_check')).map(agent => agent.name);
    if (JSON.stringify(onlyExecutor) !== JSON.stringify(['execute-agent', 'isolated-check-probe'])) {
      throw new Error(`${label}: catálogo de roles inesperado: ${onlyExecutor}`);
    }
    const direct = await session.rpc.tools.execute({ name: 'sdd_execute_check',
      arguments: { check_id: 'probe', task_id: `direct-${label}` } });
    if (direct.resultType !== 'denied' || !direct.textResultForLlm?.includes('subagente')) {
      throw new Error(`${label}: el coordinador ejecutó o no rechazó el check: ${JSON.stringify(direct)}`);
    }
    const before = (await fsp.readdir(receiptDirectory)).length;
    const events = [];
    const unsubscribe = session.on(event => {
      if (event.type.startsWith('subagent.') || event.type.startsWith('tool.execution_')) {
        events.push({ type: event.type, agent: event.data.agentName, agentId: event.agentId,
          tool: event.data.toolName ?? event.data.name, tools: event.type === 'subagent.selected' ? event.data.tools : undefined,
          callId: event.data.toolCallId, success: event.data.success });
      }
    });
    try {
      await session.sendAndWait({ prompt: `Delegación técnica de prueba ${label}. Usa task para delegar a isolated-check-probe. Pídele llamar exactamente una vez a sdd_execute_check con check_id="probe" y task_id="smoke-${label}"; después comunica el resultado observado. No edites archivos ni llames herramientas MCP.` }, 120000);
    } finally { unsubscribe(); }
    const files = (await fsp.readdir(receiptDirectory)).filter(name => name.endsWith('.json'));
    if (files.length !== before + 1) throw new Error(`${label}: esperado un recibo; hay ${files.length - before}. Eventos: ${JSON.stringify(events)}`);
    const receipts = await Promise.all(files.map(file => broker.get(file.slice(0, -5))));
    const receipt = receipts.find(item => item.taskId === `smoke-${label}`);
    if (!receipt || receipt.outcome !== 'passed' || !receipt.stdout.includes('SDD_ISOLATED_CHECK_OK')) {
      throw new Error(`${label}: recibo ausente o incorrecto: ${JSON.stringify(receipts)}`);
    }
    const child = events.find(item => item.type === 'subagent.started' && item.agent === 'isolated-check-probe');
    const toolStart = events.find(item => item.type === 'tool.execution_start'
      && item.tool === 'sdd_execute_check' && item.agentId === child?.agentId);
    if (!child || !toolStart || !events.some(item => item.type === 'tool.execution_complete'
      && item.callId === toolStart.callId && item.agentId === child.agentId && item.success)) {
      throw new Error(`${label}: falta correlación de delegación/tool: ${JSON.stringify(events)}`);
    }
    evidence.push({ stage: label, direct: direct.resultType, runId: receipt.runId,
      receiptOutcome: receipt.outcome, events });
  }
  await stage('initial');
  await session.disconnect();
  session = undefined;
  session = await client.resumeSession(sessionId, config);
  await stage('resumed');
  process.stdout.write(JSON.stringify({ status: 'passed', sessionId, evidence }, null, 2) + '\n');
}

main().catch(error => {
  process.stderr.write(`LIVE_ISOLATED_CHECK_ERROR: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}).finally(async () => {
  if (session) await session.disconnect().catch(() => undefined);
  if (sessionId) await client?.deleteSession(sessionId).catch(() => undefined);
  await client?.stop().catch(() => undefined);
  if (receiptDirectory) await fsp.rm(receiptDirectory, { recursive: true, force: true });
});
