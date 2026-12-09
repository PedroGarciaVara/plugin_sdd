const assert = require('node:assert/strict');
const Module = require('node:module');
const test = require('node:test');

const originalLoad = Module._load;
Module._load = function load(request, parent, isMain) {
  if (request === 'vscode') {
    return {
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

const { HostAccessAuditTool } = require('../dist/tools/hostAccessAuditTool');

function audit() {
  const capability = (status, cause = null, outcome = 'pass') => ({
    capability: status === 'effective' ? 'read' : 'health',
    status,
    cause,
    evidence: { outcome, summary: 'sanitized evidence', location: null },
  });
  return {
    mode: 'degraded',
    degradedReason: 'mandatory planning agent unavailable',
    rows: [{
      agent: 'execute-agent',
      session: 'session-20260924-01',
      phase: 'T06-08',
      root: { id: 'plugin_sdd_v02', path: 'C:\\workspace\\plugin_sdd_v02' },
      capabilities: {
        filesystem: [capability('effective')],
        terminal: [capability('declared', null, 'not_checked')],
        mcp: [capability('blocked', 'catalog', 'fail')],
        postgresql: [capability('absent', 'db', 'not_checked')],
      },
    }],
  };
}

function readEnvelope(result) {
  return JSON.parse(result.content[0].value);
}

test.after(() => {
  Module._load = originalLoad;
});

test('returns a sanitized local audit view without changing the four-surface contract', async () => {
  const result = await new HostAccessAuditTool().invoke(
    { input: { audit: audit() } },
    { isCancellationRequested: false },
  );
  const envelope = readEnvelope(result);

  assert.equal(envelope.ok, true);
  assert.equal(envelope.audit.execution.attribution, 'degraded-contingency');
  assert.deepEqual(Object.keys(envelope.audit.rows[0].capabilities).sort(), [
    'filesystem',
    'mcp',
    'postgresql',
    'terminal',
  ]);
  assert.equal(envelope.audit.rows[0].capabilities.mcp[0].cause, 'catalog');
  assert.equal(envelope.audit.rows[0].capabilities.postgresql[0].cause, 'db');
});

test('rejects an invalid audit without performing a host operation', async () => {
  const result = await new HostAccessAuditTool().invoke(
    { input: { audit: { mode: 'normal', rows: [] } } },
    { isCancellationRequested: false },
  );
  const envelope = readEnvelope(result);

  assert.deepEqual(envelope, {
    ok: false,
    error_code: 'INVALID_HOST_ACCESS_AUDIT',
    message: 'Host access audit is invalid or incomplete; no host operation was performed.',
  });
});