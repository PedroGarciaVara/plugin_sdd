const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');

const mcpRepoPath = path.resolve(__dirname, '..', '..', '..', 'mcp_sdd');
let currentSettings = {};
const defaultWorkspaceFolders = [
  { name: 'mcp_sdd', uri: { fsPath: mcpRepoPath } },
  { name: 'plugin_sdd_v02', uri: { fsPath: path.resolve(__dirname, '..', '..') } },
];
let currentWorkspaceFolders = defaultWorkspaceFolders;

const originalLoad = Module._load;
Module._load = function load(request, parent, isMain) {
  if (request === 'vscode') {
    return {
      workspace: {
        get workspaceFolders() { return currentWorkspaceFolders; },
        getConfiguration: () => ({
          get: (key, defaultValue) => Object.prototype.hasOwnProperty.call(currentSettings, key)
            ? currentSettings[key]
            : defaultValue,
        }),
      },
      LanguageModelTextPart: class LanguageModelTextPart {
        constructor(value) { this.value = value; }
      },
      LanguageModelToolResult: class LanguageModelToolResult {
        constructor(content) { this.content = content; }
      },
      CancellationError: class CancellationError extends Error {},
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};

const { McpRuntimeHealthTool } = require('../dist/tools/mcpRuntimeHealthTool');

function readEnvelope(result) {
  return JSON.parse(result.content[0].value);
}

function settings(overrides = {}) {
  currentSettings = {
    'mcpSdd.pythonCommand': path.join(mcpRepoPath, '.venv', 'bin', 'python'),
    'mcpSdd.module': 'mcp_sdd.server',
    'mcpSdd.additionalArgs': [],
    'mcpSdd.repoPath': mcpRepoPath,
    'mcpSdd.healthTimeoutMs': 20000,
    'mcpSdd.strictHealthGate': true,
    ...overrides,
  };
}

function probe(ok, id, requiredTools = ['project:resolve_project']) {
  return {
    id,
    mandatory: id === 'required',
    result: {
      ok,
      checked_at: '2026-09-16T00:00:00.000Z',
      message: ok ? 'healthy' : 'failed',
      status: ok ? 'sano' : 'caído',
      command: ['python', '-m', id],
      blockers: ok ? [] : ['runtime_unavailable'],
      attempts: 1,
      catalog: {
        ok,
        requiredToolMarkers: requiredTools,
        missingToolMarkers: ok ? [] : requiredTools,
        availableToolNames: ok ? requiredTools : [],
      },
      database: { status: ok ? 'verified_healthy' : 'unverified', verified: ok, ok: ok ? true : null, command: [] },
      diagnostics: { lifecycle: ok ? 'completed' : 'startup_failed', stderr: null },
    },
  };
}

function injectedTool(probes, strictHealthGate = true) {
  return new McpRuntimeHealthTool({
    resolveConfig: () => ({
      pythonCommand: 'python',
      moduleName: 'mcp_sdd.server',
      additionalArgs: [],
      repoPath: mcpRepoPath,
      healthTimeoutMs: 1000,
      strictHealthGate,
      servers: probes.map(({ id, mandatory }) => ({
        id,
        command: 'python',
        cwd: mcpRepoPath,
        transport: 'stdio',
        requiredTools: ['project:resolve_project'],
        timeoutMs: 1000,
        mandatory,
      })),
      declarationSource: 'declarative',
      configurationError: null,
    }),
    probeServers: async () => probes,
  });
}

test.after(() => {
  Module._load = originalLoad;
});

test('health tool blocks malformed declarative configuration before launching MCP', async () => {
  settings({ 'mcpSdd.servers': [{ id: 'broken' }] });
  const result = await new McpRuntimeHealthTool().invoke({
    input: { project_name: 'mcp_sdd' },
  }, { isCancellationRequested: false });
  const envelope = readEnvelope(result);

  assert.equal(envelope.ok, false);
  assert.equal(envelope.error_code, 'RUNTIME_HEALTH_FAILED');
  assert.deepEqual(envelope.blockers, ['runtime_configuration_invalid']);
  assert.equal(envelope.metadata.runtime.execution_status, 'not_started');
  assert.equal(envelope.metadata.runtime.transport.command.length, 0);
});

test('health tool probes the real MCP and returns sanitized operational metadata', async () => {
  settings();
  const result = await new McpRuntimeHealthTool().invoke({
    input: {
      project_name: 'mcp_sdd',
      local_path: mcpRepoPath,
      agent: 'agent_plugin_sdd',
      actor: 'plugin_sdd_v02',
      cycle_id: 'CYCLE-REQ05-01',
      phase: 'requirements',
      correlation_id: 'health-tool-test',
      operation: 'read',
    },
  }, { isCancellationRequested: false });
  const envelope = readEnvelope(result);

  assert.equal(envelope.ok, true);
  assert.equal(envelope.metadata.runtime.execution_status, 'completed');
  assert.equal(envelope.metadata.runtime.health.database_verified, true);
  assert.equal(envelope.metadata.runtime.health.access.access, true);
  assert.equal(envelope.metadata.runtime.runtime_root_source, 'input_local_path');
  assert.equal(envelope.metadata.runtime.transport.declaration_source, 'legacy_fallback');
  assert.ok(envelope.metadata.runtime.server_statuses.length >= 1);
  assert.doesNotMatch(JSON.stringify(envelope), /password|secret-token/);
  assert.deepEqual(envelope.metadata.runtime.project_locator, { project_name: 'mcp_sdd' });
});

test('health tool accepts a validated local_path for the MCP-SDD server invocation', async () => {
  let probedConfig;
  const tool = new McpRuntimeHealthTool({
    resolveConfig: () => ({
      pythonCommand: 'python',
      moduleName: 'mcp_sdd.server',
      additionalArgs: [],
      repoPath: 'C:\\configured\\mcp_sdd',
      healthTimeoutMs: 1000,
      strictHealthGate: true,
      servers: [{
        id: 'mcp-sdd',
        command: 'python',
        cwd: 'C:\\configured\\mcp_sdd',
        transport: 'stdio',
        requiredTools: ['project:resolve_project'],
        timeoutMs: 1000,
        mandatory: true,
      }],
      declarationSource: 'declarative',
      configurationError: null,
    }),
    validateRepoPath: () => [],
    probeServers: async (config) => {
      probedConfig = config;
      return [probe(true, 'mcp-sdd')];
    },
  });
  const localPath = 'C:\\requested\\mcp_sdd';
  const envelope = readEnvelope(await tool.invoke({
    input: { project_name: 'plugin_sdd_v02', local_path: localPath, operation: 'read' },
  }, { isCancellationRequested: false }));

  assert.equal(envelope.ok, true);
  assert.equal(probedConfig.repoPath, localPath);
  assert.equal(probedConfig.servers[0].cwd, localPath);
  assert.equal(envelope.metadata.runtime.runtime_root_source, 'input_local_path');
});

test('health tool blocks an invalid local_path before probing servers', async () => {
  let probeCalled = false;
  const tool = new McpRuntimeHealthTool({
    resolveConfig: () => ({
      pythonCommand: 'python',
      moduleName: 'mcp_sdd.server',
      additionalArgs: [],
      repoPath: 'C:\\configured\\mcp_sdd',
      healthTimeoutMs: 1000,
      strictHealthGate: true,
      servers: [{ id: 'mcp-sdd', command: 'python', cwd: 'C:\\configured\\mcp_sdd', transport: 'stdio', requiredTools: [], timeoutMs: 1000, mandatory: true }],
      declarationSource: 'declarative',
      configurationError: null,
    }),
    validateRepoPath: () => ['pyproject.toml'],
    probeServers: async () => {
      probeCalled = true;
      return [];
    },
  });
  const envelope = readEnvelope(await tool.invoke({
    input: { project_name: 'plugin_sdd_v02', local_path: 'C:\\invalid\\mcp_sdd', operation: 'read' },
  }, { isCancellationRequested: false }));

  assert.equal(envelope.ok, false);
  assert.deepEqual(envelope.blockers, ['mcp_sdd_path_invalid']);
  assert.equal(envelope.metadata.runtime.execution_status, 'not_started');
  assert.equal(probeCalled, false);
});

test('legacy fallback resolves the MCP-SDD cwd from a unique multi-root workspace folder', async () => {
  settings({ 'mcpSdd.repoPath': '' });
  let probedConfig;
  const tool = new McpRuntimeHealthTool({
    probeServers: async (config) => {
      probedConfig = config;
      return [probe(true, 'mcp-sdd')];
    },
  });
  const envelope = readEnvelope(await tool.invoke({
    input: { project_name: 'plugin_sdd_v02', agent: 'agent_plugin_sdd' },
  }, { isCancellationRequested: false }));

  assert.equal(probedConfig.repoPath, mcpRepoPath);
  assert.equal(probedConfig.servers[0].cwd, mcpRepoPath);
  assert.equal(envelope.ok, true);
  assert.equal(envelope.metadata.runtime.transport.declaration_source, 'legacy_fallback');
});

test('legacy fallback resolves a sibling MCP-SDD repository from a single plugin workspace', async () => {
  currentWorkspaceFolders = [defaultWorkspaceFolders[1]];
  settings({ 'mcpSdd.repoPath': '' });
  let probedConfig;
  const tool = new McpRuntimeHealthTool({
    probeServers: async (config) => {
      probedConfig = config;
      return [probe(true, 'mcp-sdd')];
    },
  });

  try {
    const envelope = readEnvelope(await tool.invoke({
      input: { project_name: 'plugin_sdd_v02', agent: 'agent_plugin_sdd' },
    }, { isCancellationRequested: false }));

    assert.equal(probedConfig.repoPath, mcpRepoPath);
    assert.equal(probedConfig.servers[0].cwd, mcpRepoPath);
    assert.equal(envelope.ok, true);
  } finally {
    currentWorkspaceFolders = defaultWorkspaceFolders;
  }
});

test('health tool blocks when a mandatory MCP fails', async () => {
  const result = await injectedTool([
    probe(false, 'required'),
    probe(true, 'optional'),
  ]).invoke({ input: { project_name: 'mcp_sdd' } }, { isCancellationRequested: false });
  const envelope = readEnvelope(result);

  assert.equal(envelope.ok, false);
  assert.deepEqual(envelope.blockers, ['runtime_unavailable']);
  assert.deepEqual(envelope.metadata.runtime.server_statuses.map((server) => server.id), ['required', 'optional']);
  assert.equal(envelope.metadata.runtime.transport.declaration_source, 'declarative');
});

test('health tool remains fail-closed for mandatory failures when strict mode is disabled', async () => {
  const result = await injectedTool([
    probe(false, 'required'),
  ], false).invoke({ input: { project_name: 'mcp_sdd' } }, { isCancellationRequested: false });
  const envelope = readEnvelope(result);

  assert.equal(envelope.ok, false);
  assert.deepEqual(envelope.blockers, ['runtime_unavailable']);
});

test('health tool keeps an optional MCP failure visible without blocking a healthy mandatory MCP', async () => {
  const result = await injectedTool([
    probe(true, 'required'),
    probe(false, 'optional'),
  ]).invoke({ input: { project_name: 'mcp_sdd' } }, { isCancellationRequested: false });
  const envelope = readEnvelope(result);

  assert.equal(envelope.ok, true);
  assert.equal(envelope.metadata.runtime.health.ok, true);
  assert.deepEqual(envelope.metadata.runtime.health.catalog.available_tools, ['project:resolve_project']);
  assert.equal(envelope.metadata.runtime.server_statuses.find((server) => server.id === 'optional').ok, false);
});

test('health tool evaluates Agent and agent_plugin_sdd access independently', async () => {
  const tool = new McpRuntimeHealthTool({
    resolveConfig: () => ({
      strictHealthGate: true,
      repoPath: mcpRepoPath,
      declarationSource: 'declarative',
      servers: [{ id: 'required', cwd: mcpRepoPath, mandatory: true }],
    }),
    probeServers: async () => [probe(true, 'required', ['project:resolve_project'])],
  });

  const allowed = readEnvelope(await tool.invoke({ input: { project_name: 'mcp_sdd', agent: 'Agent' } }, { isCancellationRequested: false }));
  const blocked = readEnvelope(await tool.invoke({ input: { project_name: 'missing-agent-workspace', agent: 'agent_plugin_sdd' } }, { isCancellationRequested: false }));

  assert.equal(allowed.ok, true);
  assert.equal(allowed.metadata.runtime.health.access.access, true);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.metadata.runtime.health.access.agent, 'agent_plugin_sdd');
  assert.equal(blocked.metadata.runtime.health.access.access, false);
  assert.match(blocked.metadata.runtime.health.access.blocked_reason, /workspace_inaccessible/);
});
