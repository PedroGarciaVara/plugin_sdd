const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
  probeHostAccessTerminal,
} = require('../dist/tools/hostAccessTerminalProbe');

const pluginRoot = path.resolve(__dirname, '..');
const mcpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-sdd-mcp-root-'));
test.after(() => fs.rmSync(mcpRoot, { recursive: true, force: true }));

function authorizedRoot(id, rootPath) {
  return { id, path: rootPath };
}

test('executes only the fixed plugin compile argv with an injectable runner', async () => {
  let request;
  const result = await probeHostAccessTerminal({
    probe: 'plugin_compile',
    cwd: pluginRoot,
    authorizedRoots: [authorizedRoot('plugin_sdd_v02', pluginRoot)],
    runner: async (received) => {
      request = received;
      return { exitCode: 0, stdout: 'ignored', stderr: '', timedOut: false };
    },
  });

  assert.deepEqual(request.args, ['run', 'compile']);
  assert.equal(request.cwd, pluginRoot);
  assert.equal(result.ok, true);
  assert.equal(result.status, 'passed');
  assert.equal(result.exitCode, 0);
  assert.equal(result.cause, null);
  assert.ok(result.durationMs >= 0);
});

test('executes the fixed MCP-SDD list-tools argv when its root is available', async () => {
  let request;
  const result = await probeHostAccessTerminal({
    probe: 'mcp_list_tools',
    cwd: mcpRoot,
    authorizedRoots: [authorizedRoot('mcp_sdd', mcpRoot)],
    runner: async (received) => {
      request = received;
      return { exitCode: 0, stdout: 'ignored', stderr: '', timedOut: false };
    },
  });

  assert.deepEqual(request.args, ['-m', 'mcp_sdd.server', '--list-tools']);
  assert.equal(request.cwd, mcpRoot);
  assert.equal(result.ok, true);
  assert.equal(result.status, 'passed');
  assert.equal(result.exitCode, 0);
});

test('blocks a cwd outside the opened roots without invoking the runner', async () => {
  let calls = 0;
  const result = await probeHostAccessTerminal({
    probe: 'plugin_compile',
    cwd: path.resolve(__dirname, '..', '..', 'closed-project'),
    authorizedRoots: [authorizedRoot('plugin_sdd_v02', pluginRoot)],
    runner: async () => {
      calls += 1;
      return { exitCode: 0, stdout: '', stderr: '', timedOut: false };
    },
  });

  assert.equal(calls, 0);
  assert.equal(result.ok, false);
  assert.equal(result.status, 'blocked');
  assert.equal(result.cause, 'root');
  assert.equal(result.exitCode, null);
});

test('classifies timeout and runner errors as process failures', async () => {
  const timeout = await probeHostAccessTerminal({
    probe: 'plugin_compile',
    cwd: pluginRoot,
    authorizedRoots: [authorizedRoot('plugin_sdd_v02', pluginRoot)],
    timeoutMs: 25,
    runner: async () => ({
      exitCode: null,
      stdout: '',
      stderr: '',
      timedOut: true,
    }),
  });
  const error = await probeHostAccessTerminal({
    probe: 'plugin_compile',
    cwd: pluginRoot,
    authorizedRoots: [authorizedRoot('plugin_sdd_v02', pluginRoot)],
    runner: async () => {
      throw new Error('spawn failed');
    },
  });

  assert.equal(timeout.status, 'timed_out');
  assert.equal(timeout.cause, 'process');
  assert.equal(error.status, 'failed');
  assert.equal(error.cause, 'process');
});

test('sanitizes diagnostics and does not return process output or settings', async () => {
  const result = await probeHostAccessTerminal({
    probe: 'plugin_compile',
    cwd: pluginRoot,
    authorizedRoots: [authorizedRoot('plugin_sdd_v02', pluginRoot)],
    runner: async () => ({
      exitCode: 1,
      stdout: 'settings={"password":"stdout-secret"}',
      stderr: 'token=token-secret password:password-secret dsn=postgresql://user:dsn-secret@host/db settings={"key":"value"}\ntrace',
      timedOut: false,
    }),
  });

  assert.equal(result.ok, false);
  assert.equal(result.cause, 'process');
  assert.doesNotMatch(result.diagnostic, /token-secret|password-secret|dsn-secret|settings=/i);
  assert.doesNotMatch(result.diagnostic, /\n/);
  assert.equal(JSON.stringify(result).includes('stdout-secret'), false);
});
