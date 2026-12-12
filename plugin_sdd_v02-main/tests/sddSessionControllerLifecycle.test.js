const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

function deferred() {
  let resolve, reject;
  const promise = new Promise((r, j) => { resolve = r; reject = j; });
  return { promise, resolve, reject };
}

function loadControllerWithMocks(extraMocks = {}) {
  const originalLoad = Module._load;
  const controllerPath = require.resolve('../dist/runtime/sddSessionController');
  delete require.cache[controllerPath];
  const vscode = {
    workspace: {
      workspaceFolders: [],
      onDidChangeWorkspaceFolders: () => ({ dispose() {} }),
      onDidChangeConfiguration: () => ({ dispose() {} }),
      getConfiguration: () => ({
        get: (_key, fallback) => fallback,
        inspect: () => undefined,
      }),
    },
    Uri: { joinPath: (base, ...parts) => ({ fsPath: `${base.fsPath}/${parts.join('/')}` }) },
    commands: { executeCommand: async () => undefined },
    window: {
      createOutputChannel: () => ({ appendLine() {}, show() {} }),
      showInformationMessage: () => undefined,
      showErrorMessage: () => undefined,
    },
  };
  const sdk = {
    CopilotClient: class {},
    defineTool: () => ({}),
  };
  Module._load = function(request, parent, isMain) {
    if (request === 'vscode') return vscode;
    if (request === '@github/copilot-sdk') return sdk;
    if (Object.prototype.hasOwnProperty.call(extraMocks, request)) return extraMocks[request];
    return originalLoad.call(this, request, parent, isMain);
  };
  try {
    return require('../dist/runtime/sddSessionController');
  } finally {
    Module._load = originalLoad;
  }
}

function makeController(SddSessionController) {
  const context = {
    subscriptions: [],
    extensionPath: '/tmp/plugin',
    globalStorageUri: { fsPath: '/tmp/storage' },
    secrets: { get: async () => undefined },
  };
  const output = { appendLine() {}, show() {} };
  const agentLogStore = { write_agent_record: async () => undefined };
  return new SddSessionController(context, output, agentLogStore);
}

test('real controller: disable during enableExplicit cleanup cancels before start', async () => {
  const { SddSessionController } = loadControllerWithMocks();
  const controller = makeController(SddSessionController);
  const cleanup = deferred();
  controller.enabling = cleanup.promise;
  let started = false;
  controller.start = async () => { started = true; return { enabled: true }; };

  const restart = controller.enableExplicit();
  await Promise.resolve();
  const disabling = controller.disable();
  cleanup.resolve({ enabled: false });
  await disabling;
  await assert.rejects(restart, /cancelada|desactivad/i);
  assert.equal(started, false);
  assert.equal(controller.getStatus().enabled, false);
});

test('real controller: disable during start rejects late enable and no audit is published', async () => {
  const { SddSessionController } = loadControllerWithMocks();
  const controller = makeController(SddSessionController);
  const start = deferred();
  controller.start = () => { controller.enabling = start.promise; return start.promise; };

  const restart = controller.enableExplicit();
  await Promise.resolve();
  const disabling = controller.disable();
  start.resolve({
    enabled: true,
    workspace: '/tmp/plugin',
    configurationSha256: 'sha',
  });
  await disabling;
  await assert.rejects(restart, /cancelada|desactivad/i);
  assert.equal(controller.getStatus().enabled, false);
});

test('real controller: canceled attempt is not reused and explicit restart creates a new cycle', async () => {
  const { SddSessionController } = loadControllerWithMocks();
  const controller = makeController(SddSessionController);
  const firstStart = deferred();
  const starts = [firstStart];
  controller.start = () => starts.at(-1).promise;

  const first = controller.enableExplicit();
  await Promise.resolve();
  const disabling = controller.disable();
  firstStart.resolve({ enabled: false });
  await disabling;
  await assert.rejects(first, /cancelada|desactivad/i);

  const secondStart = deferred();
  starts.push(secondStart);
  const second = controller.enableExplicit();
  await Promise.resolve();
  assert.equal(second, controller.enableRestart?.promise);
  secondStart.resolve({ enabled: true, workspace: '/tmp/plugin', configurationSha256: 'sha' });
  const status = await second;
  assert.equal(status.enabled, true);
});

test('real controller: two restarts share the current attempt and old cleanup cannot clear the new client', async () => {
  const { SddSessionController } = loadControllerWithMocks();
  const controller = makeController(SddSessionController);
  const oldStart = deferred();
  controller.start = () => oldStart.promise;

  const first = controller.enableExplicit();
  await Promise.resolve();
  const same = controller.enableExplicit();
  assert.equal(same, first);

  const disabling = controller.disable();
  const secondStart = deferred();
  controller.start = () => secondStart.promise;
  const second = controller.enableExplicit();
  await Promise.resolve();
  oldStart.resolve({ enabled: false });
  await disabling;
  await Promise.resolve();
  controller.client = { stop: async () => undefined };
  secondStart.resolve({ enabled: true, workspace: '/tmp/plugin', configurationSha256: 'sha' });
  await second;
  await Promise.resolve();
  assert.equal(controller.client.stop instanceof Function, true);
});

test('real controller: author stops after disable during inspectSession', async () => {
  const { SddSessionController } = loadControllerWithMocks();
  const controller = makeController(SddSessionController);
  const cycle = controller.lifecycle.beginExplicitRestart();
  assert.equal(controller.lifecycle.isCurrent(cycle), true);
  const inspect = deferred();
  const started = deferred();
  let sendCount = 0;
  const session = {
    sessionId: 'author-old',
    rpc: {
      tools: {
        initializeAndValidate: () => { started.resolve(); return inspect.promise; },
        getCurrentMetadata: async () => ({ tools: [] }) },
      agent: {
        list: async () => ({ agents: [] }),
        getCurrent: async () => ({ agent: { name: 'agent-test' } }),
      },
      skills: { list: async () => ({ skills: [] }) },
      mcp: { listTools: async () => ({ tools: [] }) },
      plugins: { list: async () => ({ plugins: [] }) },
    },
    sendAndWait: async () => { sendCount++; return { data: { content: '' } }; },
    abort: async () => undefined,
    disconnect: async () => undefined,
  };
  controller.client = { createSession: async () => session, stop: async () => undefined };
  controller.sessionConfig = {};
  controller.audit = { enabled: true, workspace: '/tmp/plugin', agentPluginVersion: 'test', mcpTools: [] };

  const run = controller.authorTaskTests(
    { task_id: 'task', task_key: 'task-key' },
    [],
    { artifacts: () => undefined },
    'project',
    'change',
    new AbortController().signal,
  );
  await started.promise;
  await controller.disable();
  inspect.resolve();
  await assert.rejects(run, /cancelada|desactivad/i);
  assert.equal(sendCount, 0);
});

test('real controller: worker stops after disable during inspectSession', async () => {
  const { SddSessionController } = loadControllerWithMocks();
  const controller = makeController(SddSessionController);
  const cycle = controller.lifecycle.beginExplicitRestart();
  assert.equal(controller.lifecycle.isCurrent(cycle), true);
  const inspect = deferred();
  const started = deferred();
  let sendCount = 0;
  const session = {
    sessionId: 'worker-old',
    rpc: {
      tools: {
        initializeAndValidate: () => { started.resolve(); return inspect.promise; },
        getCurrentMetadata: async () => ({ tools: [] }) },
      agent: {
        list: async () => ({ agents: [] }),
        getCurrent: async () => ({ agent: { name: 'execute-agent' } }),
      },
      skills: { list: async () => ({ skills: [] }) },
      mcp: { listTools: async () => ({ tools: [] }) },
      plugins: { list: async () => ({ plugins: [] }) },
    },
    sendAndWait: async () => { sendCount++; return { data: { content: '{}' } }; },
    abort: async () => undefined,
    disconnect: async () => undefined,
  };
  controller.client = { createSession: async () => session, stop: async () => undefined };
  controller.sessionConfig = { customAgents: [], availableTools: [] };
  controller.audit = { enabled: true, workspace: '/tmp/plugin', agentPluginVersion: 'test', mcpTools: [], staleReason: undefined };

  const run = controller.executeScheduledTask(
    { task_id: 'task', task_key: 'task-key' },
    'project',
    'change',
    new AbortController().signal,
  );
  await started.promise;
  await controller.disable();
  inspect.resolve();
  await assert.rejects(run, /cancelada|desactivad/i);
  assert.equal(sendCount, 0);
});

test('real controller: approved test repair sends remain verifying until host coverage returns', async () => {
  const { SddSessionController } = loadControllerWithMocks();
  const controller = makeController(SddSessionController);
  controller.lifecycle.beginExplicitRestart();
  const session = {
    sessionId: 'approved-repair',
    sendAndWait: async () => ({ data: { content: 'agent-test completed' } }),
    abort: async () => undefined,
  };
  controller.client = { stop: async () => undefined };
  controller.audit = { enabled: true, workspace: '/tmp/plugin', staleReason: undefined };
  controller.chatSessions.set('approved-tests-repair-1:c:s', session);

  await controller.send('repair prompt', 'approved-tests-repair-1:c:s');

  assert.equal(controller.activity.get('approved-tests-repair-1:c:s').status, 'verifying');
});

test('real controller: old send catch cannot overwrite new reusable activity', async () => {
  const { SddSessionController } = loadControllerWithMocks();
  const controller = makeController(SddSessionController);
  const oldCycle = controller.lifecycle.beginExplicitRestart();
  const sent = deferred();
  const session = {
    sessionId: 'send-old',
    sendAndWait: () => sent.promise,
    abort: async () => undefined,
    disconnect: async () => undefined,
  };
  controller.client = { stop: async () => undefined };
  controller.audit = { enabled: true, workspace: '/tmp/plugin', staleReason: undefined };
  controller.chatSessions.set('shared-key', session);
  const oldSend = controller.send('old prompt', 'shared-key');
  await Promise.resolve();
  await controller.disable();
  const newCycle = controller.lifecycle.beginExplicitRestart();
  controller.activity.start('shared-key', 'Nueva conversación');
  controller.activity.update('shared-key', 'completed', 'Nuevo ciclo completado');
  sent.reject(new Error('late old send'));
  await assert.rejects(oldSend, /late old send/);
  assert.equal(controller.activity.get('shared-key').status, 'completed');
  assert.equal(controller.lifecycle.isCurrent(oldCycle), false);
  assert.equal(controller.lifecycle.isCurrent(newCycle), true);
});

test('real controller: scheduler old finally cannot clear a new scheduler owner', async () => {
  const thirdPreflight = deferred();
  const thirdStarted = deferred();
  let preflightCalls = 0;
  const callHost = async (action) => {
    if (action === 'verify_test_catalog') return { tasks: [] };
    if (action === 'execution_preflight') {
      preflightCalls++;
      if (preflightCalls === 2) {
        thirdStarted.resolve();
        return thirdPreflight.promise;
      }
      return { workspace: '/tmp/plugin', tasks: [] };
    }
    throw new Error(`unexpected action ${action}`);
  };
  const { SddSessionController } = loadControllerWithMocks({
    './hostApprovals': { callHost, selectChange: async () => undefined },
    '../ui/hostApprovals': { callHost, selectChange: async () => undefined },
    './backendFingerprint': { backendFingerprint: () => 'sha' },
    './releaseIntegrity': { verifyReleaseIntegrity: () => ({ manifestSha256: 'manifest' }) },
  });
  const controller = makeController(SddSessionController);
  const oldCycle = controller.lifecycle.beginExplicitRestart();
  controller.client = { stop: async () => undefined };
  controller.audit = {
    enabled: true,
    workspace: '/tmp/plugin',
    configurationSha256: 'config',
    backendSha256: 'sha',
    manifestSha256: 'manifest',
  };
  controller.backendRepoPath = '/tmp/plugin';
  const run = controller.runApprovedTasks('project', 'change');
  await thirdStarted.promise;
  assert.equal(controller.scheduling, true);
  const oldAbort = controller.schedulerAbort;
  await controller.disable();
  const newAbort = new AbortController();
  const newCycle = controller.lifecycle.beginExplicitRestart();
  controller.schedulerAbort = newAbort;
  controller.scheduling = true;
  thirdPreflight.resolve({ workspace: '/tmp/plugin', tasks: [] });
  await assert.rejects(run, /cancelada|desactivad/i);
  assert.equal(controller.lifecycle.isCurrent(oldCycle), false);
  assert.equal(controller.lifecycle.isCurrent(newCycle), true);
  assert.equal(controller.scheduling, true);
  assert.equal(controller.schedulerAbort, newAbort);
});
