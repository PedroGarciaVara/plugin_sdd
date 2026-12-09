const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const panels = [];
const commands = [];
const originalLoad = Module._load;
Module._load = function (name, ...args) {
  if (name !== 'vscode') return originalLoad.call(this, name, ...args);
  return { ViewColumn: { One: 1 }, commands: { executeCommand: (...args) => { commands.push(args); return Promise.resolve(); } }, window: { createWebviewPanel: (_type, _title, _column, options) => {
    let receive, dispose;
    const panel = { options, reveal() {}, onDidDispose(fn) { dispose = fn; }, dispose() { dispose(); }, webview: { html: '', messages: [], postMessage: async value => { panel.webview.messages.push(value); }, onDidReceiveMessage(fn) { receive = fn; return { dispose() {} }; }, receive(value) { receive(value); } } };
    panels.push(panel); return panel;
  } } };
};
const { SddRequirementsView } = require('../dist/ui/sddRequirementsView');
const hostApprovals = require('../dist/ui/hostApprovals');
Module._load = originalLoad;
const tick = () => new Promise(resolve => setImmediate(resolve));
function fixture(overrides = {}) {
  let reads = 0;
  const client = { createCorrelationId: () => 'corr', listRequirements: async () => { reads++; return { state: 'empty', rows: [] }; }, ...overrides };
  const view = new SddRequirementsView(client);
  view.open({ project_name: 'project', change_id: 'change' });
  return { view, panel: panels.at(-1), reads: () => reads };
}
test('canvas handshake starts initial load exactly once and malformed messages are ignored', async () => {
  const { panel, reads } = fixture();
  await tick(); assert.equal(reads(), 0);
  for (const value of [null, undefined, [], 'ready', 1, {}, { type: 'load_detail', artifact_type: 'task', artifact_id: 'x', request_id: Infinity }]) assert.doesNotThrow(() => panel.webview.receive(value));
  panel.webview.receive({ type: 'ready' }); panel.webview.receive({ type: 'ready' });
  await tick(); assert.equal(reads(), 1);
  assert.deepEqual(panel.options.localResourceRoots, []);
  assert.equal(panel.options.enableCommandUris, false);
  const loading = panel.webview.messages.find(value => value.type === 'loading');
  assert.deepEqual(loading.context, { project: 'project', change_id: 'change' });
});
test('refresh invalidates pending detail and rejected cascade reports an error', async () => {
  let finish;
  const { panel } = fixture({ getRequirement: () => new Promise(resolve => { finish = resolve; }), listTasks: async () => { throw new Error('private backend details'); } });
  panel.webview.receive({ type: 'ready' }); await tick();
  panel.webview.receive({ type: 'load_detail', artifact_type: 'requirement', artifact_id: 'req', request_id: 1 }); await tick();
  panel.webview.receive({ type: 'retry' }); await tick();
  finish({ title: 'old', description: 'old' }); await tick();
  assert.equal(panel.webview.messages.some(value => value.type === 'detail_loaded'), false);
  panel.webview.receive({ type: 'list_tasks', specification_id: 'spec' }); await tick();
  const error = panel.webview.messages.at(-1);
  assert.equal(error.type, 'tasks'); assert.equal(error.state, 'error');
  assert.doesNotMatch(error.message, /private/);
});
test('human review invokes trusted interactive command without webview payload', async () => {
  const { panel } = fixture(); panel.webview.receive({ type: 'ready' }); await tick();
  panel.webview.receive({ type: 'request_human_review', change_id: 'injected', approved: true });
  assert.deepEqual(commands.at(-1), ['sdd.approvals.approveRequirements', { project_name: 'project', change_id: 'change' }]);
});

test('human review reloads persisted validation and reveals the canvas', async () => {
  const originalCallHost = hostApprovals.callHost;
  let approved = false;
  hostApprovals.callHost = async () => ({
    approval_status: approved ? 'approved' : 'pending',
    requirements: [{ requirement_id: 'req', version: 2 }],
  });
  try {
    const { panel, reads } = fixture({ listRequirements: async () => ({
      state: 'ready', rows: [{ requirement_id: 'req', requirement_key: 'REQ-1', title: 'Example', version: 2 }],
    }) });
    let revealed = 0;
    panel.reveal = () => { revealed++; };
    panel.webview.receive({ type: 'ready' }); await tick();
    assert.equal(panel.webview.messages.at(-1).rows[0].validation_status, 'pending');
    approved = true;
    panel.webview.receive({ type: 'request_human_review' }); await tick();
    assert.equal(revealed, 1);
    assert.equal(panel.webview.messages.at(-1).rows[0].validation_status, 'approved');
  } finally { hostApprovals.callHost = originalCallHost; }
});

test('invalid request IDs and oversized artifact IDs never reach MCP reads', async () => {
  let details = 0;
  const { panel } = fixture({ getRequirement: async () => { details++; return { title: 'valid', description: '' }; } });
  panel.webview.receive({ type: 'ready' }); await tick();
  for (const request_id of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '1']) {
    panel.webview.receive({ type: 'load_detail', artifact_type: 'requirement', artifact_id: 'req', request_id });
  }
  panel.webview.receive({ type: 'load_detail', artifact_type: 'requirement', artifact_id: 'x'.repeat(257), request_id: 1 });
  panel.webview.receive({ type: 'load_detail', artifact_type: 'requirement', artifact_id: 'req', request_id: 1, correlation_id: 'x'.repeat(129) });
  await tick(); assert.equal(details, 0);
  panel.webview.receive({ type: 'load_detail', artifact_type: 'requirement', artifact_id: 'req', request_id: 1 });
  await tick(); assert.equal(details, 1);
});

test('setup canvas performs no artifact reads and retry reopens project selection', async () => {
  const {view,panel,reads}=fixture();
  view.open({project_name:'unregistered'},'corr','Proyecto pendiente');
  panel.webview.receive({type:'ready'});await tick();
  assert.equal(reads(),0);
  assert.equal(panel.webview.messages.at(-1).type,'setup_required');
  panel.webview.receive({type:'request_human_review'});
  panel.webview.receive({type:'load_detail',artifact_type:'task',artifact_id:'invented',request_id:1});
  panel.webview.receive({type:'open_sdd_chat',query:'injected'});
  assert.deepEqual(commands.at(-1),['workbench.action.chat.open']);
  panel.webview.receive({type:'retry'});
  assert.deepEqual(commands.at(-1),['sdd.requirements.selectProject',{project_name:'unregistered'}]);
  view.open({project_name:'registered',change_id:'real-change'});await tick();
  assert.equal(reads(),1);
});

test('withdraw validation invokes host command using selected scope and refreshes', async () => {
  const { panel, reads } = fixture();
  panel.webview.receive({ type: 'ready' }); await tick();
  const before = reads();
  panel.webview.receive({ type: 'request_revoke_validation', change_id: 'injected', project_name: 'other' });
  await tick();
  assert.deepEqual(commands.at(-1), ['sdd.approvals.revokeRequirements', { project_name: 'project', change_id: 'change' }]);
  assert.equal(reads(), before + 1);
});
test('spec planning uses host-selected scope, ignores injected project and serializes clicks', async () => {
  const { panel } = fixture(); panel.webview.receive({ type: 'ready' }); await tick();
  const value = { type: 'validate_specification', specification_id: 'spec-one', expected_version: 2, project_name: 'attacker' };
  panel.webview.receive({ ...value, expected_version: Infinity });
  const before = commands.length;
  panel.webview.receive(value); panel.webview.receive(value);
  await tick();
  assert.equal(commands.length, before + 1);
  assert.deepEqual(commands.at(-1), ['sdd.specifications.validate', {
    project_name: 'project', change_id: 'change', specification_id: 'spec-one', expected_version: 2,
  }]);
  await tick(); await tick();
  assert.ok(panel.webview.messages.some(m => m.type === 'planning' && m.active === true));
});
test('manual pending execution uses selected change and serializes repeated clicks', async () => {
 const { panel } = fixture();panel.webview.receive({type:'ready'});await tick();
 const count=commands.length;
 panel.webview.receive({type:'run_pending_tasks',project_name:'attacker',change_id:'other'});
 panel.webview.receive({type:'run_pending_tasks'});await tick();
 assert.equal(commands.length,count+1);
 assert.deepEqual(commands.at(-1),['sdd.execution.run',{project_name:'project',change_id:'change'}]);
 assert.ok(panel.webview.messages.some(m=>m.type==='planning'&&m.active));
});
