const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const {
  diagnoseMcpAgentAccess,
  probeDeclaredMcpServers,
  probeMcpSddRuntime,
  resolveMcpSddRuntimeConfig,
  runCommand,
} = require('../dist/mcp/mcpSddRuntimeContract');

const mcpRepoPath = path.resolve(__dirname, '..', '..', '..', 'mcp_sdd');
const backendPython = path.join(mcpRepoPath, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const baseConfig = {
  pythonCommand: fs.existsSync(backendPython) ? backendPython : (process.platform === 'win32' ? 'python' : 'python3'),
  moduleName: 'mcp_sdd.server',
  additionalArgs: [],
  repoPath: mcpRepoPath,
  healthTimeoutMs: 5000,
  strictHealthGate: true,
};

function fakeRunner(result) {
  return async () => ({
    exitCode: 0,
    stdout: '',
    stderr: '',
    timedOut: false,
    ...result,
  });
}

function catalogRunner(toolOutput, databaseExitCode = 0, stderr = '') {
  return async (_command, args) => args.includes('--list-tools')
    ? { exitCode: 0, stdout: toolOutput, stderr, timedOut: false }
    : { exitCode: databaseExitCode, stdout: '', stderr, timedOut: false };
}

test('Windows matrix rejects relative, missing, and incomplete runtime cwd', async () => {
  const cases = [
    { repoPath: 'relative\\mcp_sdd', message: /absolute path/i },
    { repoPath: path.join(mcpRepoPath, 'missing-folder'), message: /does not exist/i },
    { repoPath: __dirname, message: /pyproject\.toml/i },
  ];

  for (const current of cases) {
    const result = await probeMcpSddRuntime({ ...baseConfig, repoPath: current.repoPath }, runCommand);
    assert.equal(result.ok, false);
    assert.deepEqual(result.blockers, ['runtime_environment_invalid']);
    assert.match(result.message, current.message);
    assert.equal(result.diagnostics.lifecycle, 'startup_failed');
    assert.equal(result.attempts, 1);
  }
});

test('Windows matrix accepts the real sibling project marker and probes stdio', async (t) => {
  if (!fs.existsSync(path.join(mcpRepoPath, 'pyproject.toml'))) {
    t.skip('sibling mcp_sdd project is not available');
    return;
  }

  const result = await probeMcpSddRuntime(baseConfig, runCommand);
  assert.equal(result.catalog.ok, true);
  assert.ok(result.command.includes('mcp_sdd.server'));
  assert.ok(['verified_healthy', 'verified_unhealthy', 'unverified'].includes(result.database.status));
  assert.ok(['completed', 'closed'].includes(result.diagnostics.lifecycle));
});

test('Windows matrix reports timeout and stderr without leaking credentials', async () => {
  const timeout = await probeMcpSddRuntime({ ...baseConfig, repoPath: undefined }, fakeRunner({
    exitCode: null,
    timedOut: true,
  }));
  assert.equal(timeout.status, 'caído');
  assert.deepEqual(timeout.blockers, ['runtime_timeout']);
  assert.equal(timeout.diagnostics.lifecycle, 'timed_out');

  const failed = await probeMcpSddRuntime({ ...baseConfig, repoPath: undefined }, fakeRunner({
    exitCode: 2,
    stderr: 'postgresql://user:secret@localhost/db?token=query-secret token=abc123 Cookie=session-cookie Authorization: Bearer bearer-token {"password":"json-secret"}',
  }));
  assert.equal(failed.status, 'no cargado');
  assert.equal(failed.diagnostics.lifecycle, 'startup_failed');
  assert.doesNotMatch(failed.diagnostics.stderr, /secret|abc123|session-cookie|bearer-token|json-secret/);
  assert.match(failed.diagnostics.stderr, /redacted/);
});

test('Windows matrix validates catalog, database health, and mandatory/optional servers', async () => {
  const requiredTools = ['alpha'];
  const config = {
    ...baseConfig,
    repoPath: undefined,
    servers: [
      { id: 'required', command: 'python', transport: 'stdio', requiredTools, timeoutMs: 1000, mandatory: true },
      { id: 'optional', command: 'python', transport: 'stdio', requiredTools: ['beta'], timeoutMs: 1000, mandatory: false },
    ],
  };
  const results = await probeDeclaredMcpServers(config, async (_command, args) => {
    if (args.includes('--list-tools')) {
      return { exitCode: 0, stdout: args.includes('beta') ? 'beta' : 'alpha', stderr: '', timedOut: false };
    }
    return { exitCode: 0, stdout: '', stderr: '', timedOut: false };
  });

  assert.deepEqual(results.map(({ id }) => id), ['required', 'optional']);
  assert.deepEqual(results.map(({ mandatory }) => mandatory), [true, false]);
  assert.equal(results[0].result.catalog.ok, true);
  assert.equal(results[1].result.catalog.ok, false);
  assert.deepEqual(results[1].result.catalog.missingToolMarkers, ['beta']);
});

test('Windows matrix exposes invalid declarative configuration and access blocking', () => {
  const config = resolveMcpSddRuntimeConfig({
    get: (key, defaultValue) => key === 'mcpSdd.servers' ? [{ id: 'broken' }] : defaultValue,
  });
  assert.match(config.configurationError, /requires id and command/i);

  const access = diagnoseMcpAgentAccess(
    'Agent',
    'workspace-a',
    ['project:resolve_project', 'spec:get_specification'],
    new Set(['project:resolve_project']),
  );
  assert.equal(access.access, false);
  assert.match(access.blocked_reason, /spec:get_specification/);
});

test('Windows matrix records a real restart attempt after startup failure', async (t) => {
  if (process.platform !== 'win32' || !fs.existsSync(path.join(mcpRepoPath, 'pyproject.toml'))) {
    t.skip('requires the Windows sibling project environment');
    return;
  }

  const result = await probeMcpSddRuntime({
    ...baseConfig,
    moduleName: 'mcp_sdd.module_that_does_not_exist',
    healthTimeoutMs: 3000,
  }, runCommand);
  assert.equal(result.ok, false);
  assert.equal(result.attempts, 2);
  assert.equal(result.diagnostics.lifecycle, 'startup_failed');
  assert.deepEqual(result.blockers, ['runtime_unavailable']);
});
