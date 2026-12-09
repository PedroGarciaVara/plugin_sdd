// Explicit opt-in: runs real Copilot workers only against a disposable DB/workspace.
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { CopilotClient } = require('@github/copilot-sdk');
const { buildSddSessionConfig, buildSessionPaths, loadSddAgents, environmentForAgentRuntime } = require('../dist/runtime/sddSessionConfig');
const { runExecutionScheduler } = require('../dist/runtime/executionScheduler');
const { decideSddPermission } = require('../dist/runtime/permissionPolicy');
const root = path.resolve(__dirname, '..');
const backend = path.resolve(root, '../../mcp_sdd');
const python = path.join(backend, '.venv/bin/python');
const url = process.env.MCP_SDD_TEST_DATABASE_URL;
const mcpUrl = process.env.MCP_SDD_TEST_MCP_DATABASE_URL;
const hostUrl = process.env.MCP_SDD_TEST_HOST_DATABASE_URL;
const events = [];
let client;

function host(fixture, action, data) {
  return new Promise((resolve, reject) => {
    const child = spawn(python, ['-m', 'mcp_sdd.host_cli'], { cwd: backend,
      env: { ...process.env, PYTHONPATH: path.join(backend, 'src'), DATABASE_URL: mcpUrl, MCP_SDD_HOST_DATABASE_URL: hostUrl },
      stdio: ['pipe', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', chunk => output += chunk);
    child.on('error', reject);
    child.on('close', () => {
      try { const response = JSON.parse(output); if (!response.ok) throw new Error(response.error); resolve(response.data); }
      catch (error) { reject(error); }
    });
    child.stdin.end(JSON.stringify({ action, project_name: fixture.project_name, change_id: fixture.change_id, current_configuration_digest: 'a'.repeat(64), current_workspace: fixture.workspace, ...data }));
  });
}

async function main() {
  const databaseName = value => typeof value === 'string'
    ? /^postgresql\+psycopg:\/\/[^/]*\/(mcp_sdd_test_[a-z0-9_]+)(?:\?|$)/i.exec(value)?.[1] : undefined;
  const databases = [url, mcpUrl, hostUrl].map(databaseName);
  if (databases.some(name => !name) || new Set(databases).size !== 1) throw new Error('All three URLs must explicitly select the same disposable mcp_sdd_test_* database');
  const fixture = JSON.parse(await fs.readFile(process.argv[2], 'utf8'));
  if (!fixture.workspace.startsWith('/tmp/sdd-live-workspace-')) throw new Error('Disposable workspace required');
  const receipts = await fs.mkdtemp(path.join(os.tmpdir(), 'sdd-live-receipts-'));
  const checks = [{ id: 'probe', argv: ['/usr/bin/python3', '-B', '-c', 'from arithmetic import add; assert add(2,3)==5; print("SDD_SCHEDULER_CHECK_OK")'], timeoutMs: 5000 }];
  const { scheduledTaskAgents } = require('../dist/runtime/scheduledTaskAgent');
  const agents = scheduledTaskAgents(loadSddAgents(root));
  const config = buildSddSessionConfig(buildSessionPaths(root, [fixture.workspace], [], []), {
    repoPath: backend, pythonCommand: python, moduleName: 'mcp_sdd.server', additionalArgs: [], healthTimeoutMs: 15000,
  }, agents);
  config.onPermissionRequest = request => decideSddPermission(request, [fixture.workspace]);
  config.agent = 'execute-agent';
  client = new CopilotClient({ mode: 'copilot-cli', workingDirectory: fixture.workspace,
    env: environmentForAgentRuntime({ ...process.env, DATABASE_URL: mcpUrl }) });
  await client.start();
  let result;
  try {
    result = await runExecutionScheduler({ workspace: fixture.workspace,
      configurationDigest: 'a'.repeat(64), receiptDirectory: receipts, checks,
      bridge: (action, data) => host(fixture, action, data),
      execute: async (task, signal) => {
        const session = await client.createSession(config);
        await session.rpc.tools.initializeAndValidate();
        const metadata = await session.rpc.tools.getCurrentMetadata();
        if (!metadata.tools.some(tool => tool.name === 'create')) throw new Error('Worker missing create tool');
        const abort = () => { void session.abort(); };
        signal.addEventListener('abort', abort, { once: true });
        session.on(event => {
          if (event.type.startsWith('tool.execution_')) events.push({ session_id: session.sessionId,
            task_id: task.task_id, type: event.type, tool: event.data.toolName,
            call_id: event.data.toolCallId, success: event.data.success });
        });
        try {
          events.push({ type: 'worker.created', task_id: task.task_id, session_id: session.sessionId });
          const response = await session.sendAndWait({ agentMode: 'interactive', prompt: `Proyecto ${fixture.project_name}, change_id ${fixture.change_id}. Tarea reservada por el host: ${JSON.stringify(task)}. Eres execute-agent, el trabajador de implementación, no el coordinador. Relee get_task_context y realiza el objetivo usando create para archivos nuevos o edit para los existentes. No cambies estados ni ejecutes comandos. Devuelve exclusivamente JSON {"status":"implemented" o "blocked","task_id":"${task.task_id}","summary":"resultado"}.` }, 180000);
          const content = response?.data.content ?? '';
          const outcome = JSON.parse(content.replace(/^```(?:json)?\s*|\s*```$/g, ''));
          events.push({ type: 'worker.result', task_id: task.task_id, session_id: session.sessionId, outcome });
          if (outcome.status !== 'implemented' || outcome.task_id !== task.task_id) throw new Error('Worker reported a blocker');
        } finally { signal.removeEventListener('abort', abort); await session.abort().catch(() => {}); await session.disconnect(); }
      },
      onState: state => { events.push({ type: 'scheduler.state', state }); process.stdout.write(`${state.status} ${state.active_task_id ?? ''}\n`); },
    });
    if (result.status !== 'completed') throw new Error(`Scheduler did not complete: ${result.reason}`);
    const final = await host(fixture, 'snapshot_final', {});
    if (!final.reports.some(r => r.candidate)) throw new Error('Immutable final candidate missing');
    await fs.writeFile('/tmp/sdd-scheduler-live-evidence.json', JSON.stringify({ status: 'passed', fixture, result, final, events, receipts }, null, 2));
    process.stdout.write('LIVE_SCHEDULER_PASSED\n');
  } catch (error) {
    await fs.writeFile('/tmp/sdd-scheduler-live-evidence.json', JSON.stringify({ status: 'failed', error: String(error), fixture, result, events }, null, 2));
    throw error;
  } finally { await client.stop().catch(() => {}); }
}
main().catch(error => { process.stderr.write(`${String(error)}\n`); process.exitCode = 1; });
