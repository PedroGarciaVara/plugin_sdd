// Opt-in: real planner delegation + host verification + automatic workers, disposable DB only.
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { CopilotClient } = require('@github/copilot-sdk');
const { buildSessionPaths, buildSddSessionConfig, loadSddAgents, environmentForAgentRuntime } = require('../dist/runtime/sddSessionConfig');
const { bundledCopilotConnection } = require('../dist/runtime/bundledCopilotRuntime');
const { decideSddPermission } = require('../dist/runtime/permissionPolicy');
const { AgentActivityStore } = require('../dist/runtime/agentActivity');
const { generateApprovedTaskPlan } = require('../dist/runtime/approvedTaskPlans');
const { scheduledTaskAgents } = require('../dist/runtime/scheduledTaskAgent');
const { runExecutionScheduler } = require('../dist/runtime/executionScheduler');
const root = path.resolve(__dirname, '..'), backend = path.resolve(root, '../../mcp_sdd');
const python = path.join(backend, '.venv/bin/python');
const events = [], activity = new AgentActivityStore();
const evidencePath = path.join(root, 'test-results/sdd-planning-live-20261201.json');
let client, fixture;
const mcpUrl = process.env.MCP_SDD_TEST_MCP_DATABASE_URL, hostUrl = process.env.MCP_SDD_TEST_HOST_DATABASE_URL;
function host(action, data = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(python, ['-m', 'mcp_sdd.host_cli'], { cwd: backend,
      env: { ...process.env, PYTHONPATH: path.join(backend, 'src'), DATABASE_URL: mcpUrl, MCP_SDD_HOST_DATABASE_URL: hostUrl }, stdio: ['pipe', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', chunk => output += chunk); child.on('error', reject);
    child.on('close', () => { try { const r = JSON.parse(output); if (!r.ok) throw new Error(r.error); resolve(r.data); } catch (e) { reject(e); } });
    child.stdin.end(JSON.stringify({ action, project_name: fixture.project_name, change_id: fixture.change_id,
      current_configuration_digest: 'a'.repeat(64), current_workspace: fixture.workspace, ...data }));
  });
}
function observe(session, key) {
  session.on(event => {
    activity.sdkEvent(key, event);
    if (event.type.startsWith('subagent.') || event.type.startsWith('tool.execution_')) events.push({ type: event.type,
      session_id: session.sessionId, agent: event.data.agentName, agent_id: event.agentId,
      tool: event.data.toolName, call_id: event.data.toolCallId, success: event.data.success });
  });
}
async function main() {
  const names = [mcpUrl, hostUrl].map(v => typeof v === 'string' && /^postgresql\+psycopg:\/\/[^/]*\/(mcp_sdd_test_[a-z0-9_]+)(?:\?|$)/i.exec(v)?.[1]);
  if (names.some(v => !v) || new Set(names).size !== 1) throw new Error('Explicit matching disposable database URLs required');
  fixture = JSON.parse(await fs.readFile(process.argv[2], 'utf8'));
  if (!fixture.workspace.startsWith('/tmp/sdd-live-workspace-')) throw new Error('Disposable workspace required');
  const paths = buildSessionPaths(root, [fixture.workspace], [], []), agents = loadSddAgents(root);
  const config = buildSddSessionConfig(paths, { repoPath: backend, pythonCommand: python, moduleName: 'mcp_sdd.server', additionalArgs: [], healthTimeoutMs: 15000 }, agents);
  config.onPermissionRequest = request => decideSddPermission(request, [fixture.workspace]);
  config.mcpServers['mcp-sdd'].env.DATABASE_URL = mcpUrl;
  client = new CopilotClient({ mode: 'copilot-cli', connection: bundledCopilotConnection(root), workingDirectory: fixture.workspace,
    env: environmentForAgentRuntime({ ...process.env, DATABASE_URL: mcpUrl }) });
  await client.start();
  const locator = { project_name: fixture.project_name, change_id: fixture.change_id };
  let verified, result;
  try {
    const runtime = { activity, enable: async () => {}, send: async (prompt, key) => {
      const session = await client.createSession(config); observe(session, key);
      try { return (await session.sendAndWait({ prompt, agentMode: 'interactive' }, 480000))?.data.content ?? ''; }
      finally { await session.abort().catch(() => {}); await session.disconnect(); }
    } };
    // Host rechecks the version shown by the fixture and the automatic approval.
    const spec = await host('validate_specification', { specification_id: fixture.specification_id, expected_version: 2 });
    const verify = async () => verified = await host('verify_task_plans', {
      specification_id: spec.specification_id, expected_specification_digest: spec.specification_digest });
    await generateApprovedTaskPlan(runtime, locator, spec, verify);
    if (verified.task_ids.length !== 2) throw new Error('Expected exactly two atomic tasks');
    const original = JSON.stringify(verified);
    // Retry must reuse persisted IDs instead of duplicating a plan/tasks.
    await generateApprovedTaskPlan(runtime, locator, spec, verify);
    if (JSON.stringify(verified) !== original) throw new Error('Retry changed persisted plan/task IDs');
    const workerConfig = { ...config, agent: 'execute-agent', customAgents: scheduledTaskAgents(agents) };
    result = await runExecutionScheduler({ workspace: fixture.workspace, configurationDigest: 'a'.repeat(64),
      receiptDirectory: await fs.mkdtemp(path.join(os.tmpdir(), 'sdd-planning-receipts-')),
      checks: [{ id: 'addition', argv: ['/usr/bin/python3', '-B', '-c', 'from arithmetic import add; assert add(2,3)==5; print("ADDITION_OK")'], timeoutMs: 5000 }],
      bridge: host,
      onState: state => { events.push({ type: 'scheduler.state', state }); process.stdout.write(`${state.status} ${state.task?.status ?? ''}\n`); },
      execute: async (task, signal) => {
        const session = await client.createSession(workerConfig); observe(session, `worker:${task.task_id}`);
        events.push({ type: 'worker.created', session_id: session.sessionId, task_id: task.task_id });
        const abort = () => { void session.abort(); }; signal.addEventListener('abort', abort, { once: true });
        try {
          const response = await session.sendAndWait({ agentMode: 'interactive', prompt: `Project ${fixture.project_name}, change ${fixture.change_id}. Reserved task: ${JSON.stringify(task)}. Re-read get_task_context. Implement only this task with create/edit/apply_patch. Do not execute shell, update status or run checks. Return exclusively JSON {"status":"implemented" or "blocked","task_id":"${task.task_id}","summary":"result"}.` }, 240000);
          const outcome = JSON.parse((response?.data.content ?? '').replace(/^```(?:json)?\s*|\s*```$/g, ''));
          if (outcome.status !== 'implemented' || outcome.task_id !== task.task_id) throw new Error('Worker blocked');
        } finally { signal.removeEventListener('abort', abort); await session.abort().catch(() => {}); await session.disconnect(); }
      },
    });
    if (result.status !== 'completed') throw new Error(`Scheduler ${result.status}: ${result.reason}`);
    const readme = await fs.readFile(path.join(fixture.workspace, 'README.md'), 'utf8');
    if (!/add/.test(readme)) throw new Error('README missing addition documentation');
    const final = await host('snapshot_final');
    if (!final.reports.some(r => r.candidate)) throw new Error('Final candidate missing');
    await fs.writeFile(evidencePath, JSON.stringify({ status: 'passed', fixture, verified, result, events, activity: activity.list(), final }, null, 2));
    console.log('LIVE_PLANNING_AND_EXECUTION_PASSED');
  } catch (error) {
    await fs.writeFile(evidencePath, JSON.stringify({ status: 'failed', error: String(error), fixture, verified, result, events, activity: activity.list() }, null, 2));
    throw error;
  } finally { await client.stop().catch(() => {}); }
}
main().catch(e => { console.error(String(e)); process.exitCode = 1; });
