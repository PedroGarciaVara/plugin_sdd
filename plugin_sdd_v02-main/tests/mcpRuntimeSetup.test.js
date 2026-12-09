const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const registeredCommands = new Map();
let treeProvider;
let workspaceFolders = [];
let configuration = {};

class EventEmitter {
  event() {}
  fire() {}
  dispose() {}
}

class TreeItem {
  constructor(label, collapsibleState) {
    this.label = label;
    this.collapsibleState = collapsibleState;
  }
}

class CancellationTokenSource {
  token = { isCancellationRequested: false };
  dispose() {}
}

const vscodeMock = {
  EventEmitter,
  TreeItem,
  TreeItemCollapsibleState: { None: 0 },
  ThemeIcon: class ThemeIcon { constructor(id) { this.id = id; } },
  CancellationTokenSource,
  workspace: {
    get workspaceFolders() { return workspaceFolders; },
    getConfiguration: () => ({
      get: (key, defaultValue) => Object.prototype.hasOwnProperty.call(configuration, key)
        ? configuration[key]
        : defaultValue,
    }),
  },
  window: {
    registerTreeDataProvider: (_id, provider) => {
      treeProvider = provider;
      return { dispose() {} };
    },
    showInformationMessage: async () => undefined,
    showWarningMessage: async () => undefined,
    showErrorMessage: async () => undefined,
  },
  commands: {
    registerCommand: (name, handler) => {
      registeredCommands.set(name, handler);
      return { dispose() {} };
    },
  },
  LanguageModelTextPart: class LanguageModelTextPart {
    constructor(value) { this.value = value; }
  },
};

const originalLoad = Module._load;
Module._load = function load(request, parent, isMain) {
  if (request === 'vscode') return vscodeMock;
  return originalLoad.call(this, request, parent, isMain);
};

const { registerMcpRuntimeSetup } = require('../dist/ui/mcpRuntimeSetup');

test.after(() => {
  Module._load = originalLoad;
});

test('panel confirms each preflight attempt and can relaunch the health gate', async () => {
  const repoPath = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-sdd-mcp-runtime-'));
  fs.mkdirSync(path.join(repoPath, 'src', 'mcp_sdd'), { recursive: true });
  for (const file of ['pyproject.toml', 'src/mcp_sdd/server.py', 'src/mcp_sdd/config.py']) {
    fs.writeFileSync(path.join(repoPath, file), '');
  }
  workspaceFolders = [{
    name: 'plugin_sdd_v02',
    uri: { fsPath: path.resolve(__dirname, '..') },
  }];
  configuration = {
    'mcpSdd.pythonCommand': 'python',
    'mcpSdd.module': 'mcp_sdd.server',
    'mcpSdd.additionalArgs': [],
    'mcpSdd.repoPath': repoPath,
    'mcpSdd.healthTimeoutMs': 20000,
    'mcpSdd.strictHealthGate': true,
  };
  registeredCommands.clear();
  const subscriptions = [];
  const outputs = [];
  const pendingInvocations = [];
  const healthTool = {
    invoke: (options) => new Promise((resolve) => {
      pendingInvocations.push({
        input: options.input,
        complete: (executionStatus = 'completed', blockers = [], resultOptions = {}) => resolve({
          content: [new vscodeMock.LanguageModelTextPart(JSON.stringify({
            ok: resultOptions.ok ?? executionStatus === 'completed',
            blockers,
            metadata: {
              runtime: {
                correlation_id: options.input.correlation_id,
                checked_at: '2026-09-28T12:00:00.000Z',
                execution_status: executionStatus,
                health: {
                  database_status: 'verified_healthy',
                  access: { blocked_reason: resultOptions.blockedReason ?? null },
                },
              },
            },
          }))],
        }),
      });
    }),
  };

  try {
    registerMcpRuntimeSetup({ subscriptions }, healthTool, { appendLine: (line) => outputs.push(line) });
    const runPreflight = registeredCommands.get('sdd.runMcpRuntimePreflight');
    assert.equal(typeof runPreflight, 'function');

    const firstRun = runPreflight();
    const inProgress = (await treeProvider.getChildren()).find((item) => item.label === 'Preflight');
    assert.match(inProgress.description, /^En curso/u);
    assert.equal(pendingInvocations.length, 1);
    assert.equal(pendingInvocations[0].input.operation, 'read');
    assert.equal(pendingInvocations[0].input.project_name, 'plugin_sdd_v02');
    assert.equal(pendingInvocations[0].input.local_path, repoPath);
    const firstCorrelationId = pendingInvocations[0].input.correlation_id;
    pendingInvocations[0].complete();
    await firstRun;

    const completed = (await treeProvider.getChildren()).find((item) => item.label === 'Preflight');
    assert.match(completed.description, /^Completado · OK · PostgreSQL verified_healthy/u);
    assert.match(completed.tooltip, new RegExp(firstCorrelationId));

    workspaceFolders = [];
    const secondRun = runPreflight();
    assert.equal(pendingInvocations.length, 2);
    assert.notEqual(pendingInvocations[1].input.correlation_id, firstCorrelationId);
    assert.equal(pendingInvocations[1].input.project_name, path.basename(repoPath));
    pendingInvocations[1].complete();
    await secondRun;
    assert.equal(outputs.length, 2);
    assert.match(outputs[1], /Gate ejecutado/u);

    workspaceFolders = [{ name: 'plugin_sdd', uri: { fsPath: path.resolve(__dirname, '..') } }];
    const blockedRun = runPreflight();
    assert.equal(pendingInvocations[2].input.project_name, 'plugin_sdd');
    pendingInvocations[2].complete('completed', [], {
      ok: false,
      blockedReason: 'workspace_inaccessible;/home/private/credentials.json',
    });
    await blockedRun;
    const blocked = (await treeProvider.getChildren()).find((item) => item.label === 'Preflight');
    assert.match(blocked.description, /^Completado · Bloqueado/u);
    assert.match(blocked.tooltip, /blocked_reason=workspace_inaccessible/u);
    assert.doesNotMatch(blocked.tooltip, /\/home\/private\/credentials\.json/u);

    const notStartedRun = runPreflight();
    pendingInvocations[3].complete('not_started', ['mcp_sdd_path_invalid']);
    await notStartedRun;
    const notStarted = (await treeProvider.getChildren()).find((item) => item.label === 'Preflight');
    assert.match(notStarted.description, /^No ejecutado/u);
    assert.match(notStarted.tooltip, /mcp_sdd_path_invalid/u);
    assert.equal(outputs.length, 4);
  } finally {
    fs.rmSync(repoPath, { recursive: true, force: true });
    workspaceFolders = [];
    configuration = {};
    registeredCommands.clear();
  }
});
