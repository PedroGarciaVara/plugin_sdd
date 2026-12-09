const assert = require('node:assert/strict');
const test = require('node:test');
const {
  createHostAccessAuditMatrix,
  evaluateHostAccessExecution,
  reconcileHostAccessCapabilities,
} = require('../dist/tools/hostAccessAuditContract');

function row(overrides = {}) {
  return {
    agent: 'execute-agent',
    session: 'session-20260924-01',
    phase: 'T06-01',
    root: { id: 'plugin_sdd_v02', path: 'C:\\workspace\\plugin_sdd_v02' },
    capabilities: {
      filesystem: [
        {
          capability: 'read',
          status: 'effective',
          cause: null,
          evidence: { outcome: 'pass', summary: 'archivo permitido', location: 'src/tools' },
        },
      ],
      terminal: [
        {
          capability: 'compile',
          status: 'declared',
          cause: null,
          evidence: { outcome: 'not_checked', summary: null, location: null },
        },
      ],
      mcp: [
        {
          capability: 'catalog',
          status: 'blocked',
          cause: 'catalog',
          evidence: { outcome: 'fail', summary: 'catalogo no verificado', location: null },
        },
      ],
      postgresql: [
        {
          capability: 'health',
          status: 'absent',
          cause: 'db',
          evidence: { outcome: 'not_checked', summary: 'DB no verificada', location: null },
        },
      ],
    },
    ...overrides,
  };
}

test('creates a four-surface audit matrix and marks degraded attribution', () => {
  const matrix = createHostAccessAuditMatrix({
    mode: 'degraded',
    degradedReason: 'mandatory planning agent unavailable',
    rows: [row()],
  });

  assert.equal(matrix.schemaVersion, 1);
  assert.deepEqual(matrix.execution, {
    mode: 'degraded',
    attribution: 'degraded-contingency',
    reason: 'mandatory planning agent unavailable',
  });
  assert.deepEqual(Object.keys(matrix.rows[0].capabilities).sort(), [
    'filesystem',
    'mcp',
    'postgresql',
    'terminal',
  ]);
  assert.equal(matrix.rows[0].capabilities.mcp[0].cause, 'catalog');
  assert.equal(matrix.rows[0].capabilities.postgresql[0].cause, 'db');
});

test('sanitizes evidence without retaining secrets or newlines', () => {
  const matrix = createHostAccessAuditMatrix({
    mode: 'normal',
    rows: [row({
      capabilities: {
        ...row().capabilities,
        filesystem: [{
          capability: 'read',
          status: 'effective',
          cause: null,
          evidence: {
            outcome: 'pass',
            summary: 'token=super-secret\npassword: another-secret',
            location: 'postgresql://user:db-secret@example.test/app',
          },
        }],
      },
    })],
  });

  const evidence = matrix.rows[0].capabilities.filesystem[0].evidence;
  assert.equal(evidence.sanitized, true);
  assert.doesNotMatch(evidence.summary, /super-secret|another-secret|\n/);
  assert.equal(evidence.location, 'postgresql://[redacted]');
});

test('requires actionable causes for absent or blocked capabilities', () => {
  assert.throws(
    () => createHostAccessAuditMatrix({
      mode: 'normal',
      rows: [row({
        capabilities: {
          ...row().capabilities,
          mcp: [{
            capability: 'catalog',
            status: 'blocked',
            cause: null,
            evidence: { outcome: 'fail', summary: 'blocked', location: null },
          }],
        },
      })],
    }),
    /cause es obligatoria/,
  );
});

test('keeps cause classification specific to the audited surface', () => {
  assert.throws(
    () => createHostAccessAuditMatrix({
      mode: 'normal',
      rows: [row({
        capabilities: {
          ...row().capabilities,
          postgresql: [{
            capability: 'health',
            status: 'blocked',
            cause: 'catalog',
            evidence: { outcome: 'fail', summary: 'blocked', location: null },
          }],
        },
      })],
    }),
    /no corresponde a la superficie postgresql/,
  );
});

test('reconciles declared and effective capabilities without conflating non-critical failures', () => {
  const capabilities = reconcileHostAccessCapabilities({
    declarations: [
      { surface: 'filesystem', capability: 'read', source: 'frontmatter' },
      { surface: 'terminal', capability: 'compile', source: 'configuration' },
      { surface: 'mcp', capability: 'catalog', source: 'manifest' },
      { surface: 'postgresql', capability: 'health', source: 'manifest', critical: false },
    ],
    runtimeEvidence: [
      {
        surface: 'filesystem',
        capability: 'read',
        evidence: { outcome: 'pass', summary: 'runtime confirmado', location: 'src/tools' },
      },
      {
        surface: 'terminal',
        capability: 'compile',
        evidence: { outcome: 'not_checked', summary: 'sin probe en T06-03', location: null },
      },
      {
        surface: 'mcp',
        capability: 'catalog',
        cause: 'catalog',
        evidence: { outcome: 'fail', summary: 'runtime bloqueado', location: null },
      },
      {
        surface: 'postgresql',
        capability: 'health',
        cause: 'db',
        evidence: { outcome: 'fail', summary: 'capacidad no critica no verificada', location: null },
      },
      {
        surface: 'terminal',
        capability: 'shell',
        evidence: { outcome: 'pass', summary: 'runtime sin declaracion', location: null },
      },
    ],
  });

  assert.equal(capabilities.filesystem[0].status, 'effective');
  assert.equal(capabilities.terminal.find((entry) => entry.capability === 'compile').status, 'declared');
  assert.equal(capabilities.terminal.find((entry) => entry.capability === 'shell').status, 'absent');
  assert.equal(capabilities.mcp[0].status, 'blocked');
  assert.equal(capabilities.mcp[0].cause, 'catalog');
  assert.equal(capabilities.postgresql[0].status, 'declared');
  assert.equal(capabilities.postgresql[0].cause, null);
});

test('blocks a missing critical capability with a stable actionable cause', () => {
  const matrix = createHostAccessAuditMatrix({ mode: 'normal', rows: [row()] });
  const decision = evaluateHostAccessExecution({
    execution: matrix.execution,
    capabilities: matrix.rows[0].capabilities,
    required: [{ surface: 'filesystem', capability: 'write' }],
  });

  assert.equal(decision.allowed, false);
  assert.equal(decision.status, 'blocked');
  assert.equal(decision.reason, 'capability_absent');
  assert.equal(decision.cause, 'tool');
  assert.equal(decision.surface, 'filesystem');
  assert.match(decision.message, /HOST_ACCESS_BLOCKED: capability_absent; cause=tool/);
});

test('blocks a declared but non-effective critical capability without granting degraded bypass', () => {
  const matrix = createHostAccessAuditMatrix({
    mode: 'degraded',
    degradedReason: 'mandatory agent unavailable',
    rows: [row({
      capabilities: {
        ...row().capabilities,
        terminal: [{
          capability: 'compile',
          status: 'declared',
          cause: null,
          evidence: { outcome: 'not_checked', summary: 'probe pendiente', location: null },
        }],
      },
    })],
  });
  const decision = evaluateHostAccessExecution({
    execution: matrix.execution,
    capabilities: matrix.rows[0].capabilities,
    required: [{ surface: 'terminal', capability: 'compile' }],
  });

  assert.equal(decision.allowed, false);
  assert.equal(decision.status, 'blocked');
  assert.equal(decision.reason, 'capability_not_effective');
  assert.equal(decision.cause, 'terminal');
  assert.equal(decision.attribution, 'degraded-contingency');
});

test('classifies a host-blocked critical capability with its surface-specific cause', () => {
  const matrix = createHostAccessAuditMatrix({
    mode: 'normal',
    rows: [row({
      capabilities: {
        ...row().capabilities,
        mcp: [{
          capability: 'catalog',
          status: 'blocked',
          cause: 'catalog',
          evidence: { outcome: 'fail', summary: 'catalogo no disponible', location: null },
        }],
      },
    })],
  });
  const decision = evaluateHostAccessExecution({
    execution: matrix.execution,
    capabilities: matrix.rows[0].capabilities,
    required: [{ surface: 'mcp', capability: 'catalog' }],
  });

  assert.equal(decision.allowed, false);
  assert.equal(decision.reason, 'host_blocked');
  assert.equal(decision.cause, 'catalog');
  assert.equal(decision.surface, 'mcp');
});

test('allows a non-critical unavailable capability and preserves independent surfaces', () => {
  const matrix = createHostAccessAuditMatrix({ mode: 'normal', rows: [row()] });
  const decision = evaluateHostAccessExecution({
    execution: matrix.execution,
    capabilities: matrix.rows[0].capabilities,
    required: [
      { surface: 'filesystem', capability: 'read' },
      { surface: 'postgresql', capability: 'health', critical: false },
    ],
  });

  assert.equal(decision.allowed, true);
  assert.equal(decision.status, 'allowed');
  assert.equal(decision.reason, 'none');
  assert.deepEqual(decision.issues, [{
    surface: 'postgresql',
    capability: 'health',
    critical: false,
    status: 'absent',
    reason: 'capability_absent',
    cause: 'db',
  }]);
});

test('returns traceable degraded mode only after critical capabilities are effective', () => {
  const matrix = createHostAccessAuditMatrix({
    mode: 'degraded',
    degradedReason: 'planning agent unavailable; token=secret-value',
    rows: [row({
      capabilities: {
        ...row().capabilities,
        terminal: [{
          capability: 'compile',
          status: 'effective',
          cause: null,
          evidence: { outcome: 'pass', summary: 'compile confirmado', location: 'src' },
        }],
      },
    })],
  });
  const decision = evaluateHostAccessExecution({
    execution: matrix.execution,
    capabilities: matrix.rows[0].capabilities,
    required: [{ surface: 'terminal', capability: 'compile' }],
  });

  assert.equal(decision.allowed, true);
  assert.equal(decision.status, 'degraded');
  assert.equal(decision.reason, 'degraded_contingency');
  assert.equal(decision.attribution, 'degraded-contingency');
  assert.doesNotMatch(decision.executionReason, /secret-value/);
  assert.match(decision.message, /no bypass granted/);
});

test('rejects an attribution that would turn degraded execution into agent execution', () => {
  const matrix = createHostAccessAuditMatrix({ mode: 'degraded', degradedReason: 'contingency', rows: [row()] });

  assert.throws(
    () => evaluateHostAccessExecution({
      execution: { ...matrix.execution, attribution: 'standard' },
      capabilities: matrix.rows[0].capabilities,
      required: [],
    }),
    /no puede atribuir un modo degradado/,
  );
});