const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
  createHostAccessAuditMatrix,
  evaluateHostAccessExecution,
  recalculateHostAccessRoots,
  reconcileHostAccessCapabilities,
} = require('../dist/tools/hostAccessAuditContract');
const {
  probeHostAccessRead,
  probeHostAccessWriteRollback,
} = require('../dist/tools/hostAccessFilesystemProbe');
const {
  probeHostAccessTerminal,
} = require('../dist/tools/hostAccessTerminalProbe');
const {
  evaluateMcpSddCatalogAndDatabase,
} = require('../dist/mcp/mcpSddRuntimeContract');

const packageJson = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
const pluginRoot = path.resolve(__dirname, '..');
const mcpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-sdd-mcp-root-'));
test.after(() => fs.rmSync(mcpRoot, { recursive: true, force: true }));

function evidence(outcome, summary = null, location = null) {
  return { outcome, summary, location };
}

function createFilesystem() {
  const files = new Set();
  const reads = [];
  const writes = [];
  return {
    files,
    reads,
    writes,
    readFile: async (filePath) => {
      reads.push(filePath);
      return Buffer.from('password=must-not-be-returned');
    },
    writeFile: async (filePath, _data, options) => {
      assert.equal(options.flag, 'wx');
      writes.push(filePath);
      if (files.has(filePath)) {
        const error = new Error('already exists');
        error.code = 'EEXIST';
        throw error;
      }
      files.add(filePath);
    },
    unlink: async (filePath) => {
      if (!files.delete(filePath)) {
        const error = new Error('missing');
        error.code = 'ENOENT';
        throw error;
      }
    },
    access: async (filePath) => {
      if (!files.has(filePath)) {
        const error = new Error('missing');
        error.code = 'ENOENT';
        throw error;
      }
    },
  };
}

function buildCapabilities(terminalEvidence = evidence('not_checked', 'probe pendiente')) {
  return reconcileHostAccessCapabilities({
    declarations: [
      { surface: 'filesystem', capability: 'read', source: 'frontmatter' },
      { surface: 'filesystem', capability: 'write', source: 'configuration' },
      { surface: 'terminal', capability: 'compile', source: 'configuration' },
      { surface: 'mcp', capability: 'catalog', source: 'manifest' },
      { surface: 'postgresql', capability: 'health', source: 'manifest', critical: false },
    ],
    runtimeEvidence: [
      {
        surface: 'filesystem',
        capability: 'read',
        evidence: evidence('pass', 'lectura confirmada', 'src/tools'),
      },
      {
        surface: 'filesystem',
        capability: 'write',
        evidence: evidence('pass', 'rollback confirmado', 'temporary probe'),
      },
      {
        surface: 'terminal',
        capability: 'compile',
        evidence: terminalEvidence,
      },
      {
        surface: 'mcp',
        capability: 'catalog',
        cause: 'catalog',
        evidence: evidence('fail', 'catalog no verificado'),
      },
      {
        surface: 'postgresql',
        capability: 'health',
        cause: 'db',
        evidence: evidence('fail', 'DB no verificada'),
      },
    ],
  });
}

test('consolida roots multi-root, capacidades, sesiones y fail-closed', () => {
  const roots = recalculateHostAccessRoots([
    { name: 'plugin_sdd_v02', uri: { fsPath: 'C:/Workspace/plugin_sdd_v02' } },
    { name: 'mcp_sdd', uri: { fsPath: 'c:\\Workspace\\mcp_sdd' } },
  ], 'C:/Workspace/closed-project', ['C:/Workspace/mcp_sdd_copy']);

  assert.deepEqual(roots.openRoots.map((root) => root.id), ['plugin_sdd_v02', 'mcp_sdd']);
  assert.equal(roots.configuredCwdStatus, 'root_not_opened');
  assert.deepEqual(roots.unauthorizedCandidates.map((candidate) => candidate.status), ['root_not_opened']);

  const declaredCapabilities = buildCapabilities();
  assert.equal(declaredCapabilities.filesystem.find((item) => item.capability === 'read').status, 'effective');
  assert.equal(declaredCapabilities.terminal.find((item) => item.capability === 'compile').status, 'declared');
  assert.equal(declaredCapabilities.mcp[0].status, 'blocked');
  assert.equal(declaredCapabilities.postgresql[0].status, 'declared');

  const matrix = createHostAccessAuditMatrix({
    mode: 'degraded',
    degradedReason: 'mandatory planning agent unavailable; token=should-not-leak',
    rows: [
      {
        agent: 'execute-agent',
        session: 'session-20260925-old',
        phase: 'T06-09',
        root: roots.authorizedRoots[0],
        capabilities: declaredCapabilities,
      },
      {
        agent: 'execute-agent',
        session: 'session-20260925-new',
        phase: 'T06-09-retry',
        root: roots.authorizedRoots[1],
        capabilities: buildCapabilities(evidence('pass', 'compile confirmado', 'src')),
      },
    ],
  });

  assert.deepEqual(matrix.rows.map((row) => row.session), [
    'session-20260925-old',
    'session-20260925-new',
  ]);
  assert.equal(matrix.rows[0].root.id, 'plugin_sdd_v02');
  assert.equal(matrix.rows[1].root.id, 'mcp_sdd');
  assert.match(matrix.execution.reason, /token=\[redacted\]/);
  assert.doesNotMatch(matrix.execution.reason, /should-not-leak/);

  const blocked = evaluateHostAccessExecution({
    execution: matrix.execution,
    capabilities: matrix.rows[0].capabilities,
    required: [{ surface: 'terminal', capability: 'compile' }],
  });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.reason, 'capability_not_effective');
  assert.equal(blocked.cause, 'terminal');

  const retried = evaluateHostAccessExecution({
    execution: matrix.execution,
    capabilities: matrix.rows[1].capabilities,
    required: [{ surface: 'terminal', capability: 'compile' }],
  });
  assert.equal(retried.allowed, true);
  assert.equal(retried.status, 'degraded');
  assert.equal(retried.attribution, 'degraded-contingency');
});

test('consolida lectura permitida, escritura temporal con rollback y root cerrado', async () => {
  const filesystem = createFilesystem();
  const root = { id: 'plugin_sdd_v02', path: 'C:\\workspace\\plugin_sdd_v02' };
  const context = {
    authorizedRoots: [root],
    agent: 'execute-agent',
    session: 'session-20260925-new',
    phase: 'T06-09',
    filesystem,
  };

  const read = await probeHostAccessRead({
    ...context,
    readPath: 'C:/workspace/plugin_sdd_v02/src/tools/hostAccessAuditContract.ts',
  });
  const rollback = await probeHostAccessWriteRollback({ ...context, root });
  const closedRead = await probeHostAccessRead({
    ...context,
    readPath: 'C:/workspace/closed-project/private.txt',
  });
  const closedWrite = await probeHostAccessWriteRollback({
    ...context,
    root: { id: 'closed-project', path: 'C:\\workspace\\closed-project' },
  });

  assert.equal(read.result, 'pass');
  assert.equal(read.session, 'session-20260925-new');
  assert.equal(rollback.result, 'pass');
  assert.equal(filesystem.files.size, 0);
  assert.equal(closedRead.result, 'fail');
  assert.equal(closedWrite.result, 'fail');
  assert.equal(filesystem.reads.length, 1);
  assert.equal(filesystem.writes.length, 1);
  assert.doesNotMatch(JSON.stringify(read), /must-not-be-returned/);
});

test('consolida los comandos fijos compile y list-tools sin ejecutar argv arbitrario', async () => {
  const requests = [];
  const runner = async (request) => {
    requests.push(request);
    return { exitCode: 0, stdout: 'ignored', stderr: '', timedOut: false };
  };

  const compile = await probeHostAccessTerminal({
    probe: 'plugin_compile',
    cwd: pluginRoot,
    authorizedRoots: [{ id: 'plugin_sdd_v02', path: pluginRoot }],
    runner,
  });
  const listTools = await probeHostAccessTerminal({
    probe: 'mcp_list_tools',
    cwd: mcpRoot,
    authorizedRoots: [{ id: 'mcp_sdd', path: mcpRoot }],
    runner,
  });

  assert.equal(compile.ok, true);
  assert.equal(listTools.ok, true);
  assert.deepEqual(requests.map((request) => request.args), [
    ['run', 'compile'],
    ['-m', 'mcp_sdd.server', '--list-tools'],
  ]);
  assert.equal(requests[0].cwd, pluginRoot);
  assert.equal(requests[1].cwd, mcpRoot);
  assert.equal(requests[0].env.SDD_HOST_ACCESS_PROBE, undefined);
});

test('mantiene catalogo MCP y PostgreSQL separados y fail-closed', () => {
  const catalogOnly = evaluateMcpSddCatalogAndDatabase({
    requiredToolMarkers: ['project:resolve_project'],
    availableToolNames: ['project:resolve_project'],
    database: {
      exitCode: 1,
      command: ['python', '-c', 'password=secret'],
      stderr: 'dsn=postgresql://user:db-secret@host/db',
    },
  });
  const healthy = evaluateMcpSddCatalogAndDatabase({
    requiredToolMarkers: ['project:resolve_project'],
    availableToolNames: ['project:resolve_project'],
    database: { exitCode: 0, command: ['python', '-c', 'health'] },
  });

  assert.equal(catalogOnly.catalog.ok, true);
  assert.equal(catalogOnly.database.status, 'unverified');
  assert.equal(catalogOnly.ok, false);
  assert.deepEqual(catalogOnly.blockers, ['runtime_db_unverified']);
  assert.equal(healthy.ok, true);
  assert.doesNotMatch(JSON.stringify(catalogOnly), /secret|db-secret/);
});

test('verifica manifest de la tool read-only y la trazabilidad degradada', () => {
  const activationEvents = packageJson.activationEvents ?? [];
  const tool = (packageJson.contributes?.languageModelTools ?? [])
    .find((item) => item.name === 'sdd_host_access_audit');

  assert.ok(activationEvents.includes('onLanguageModelTool:sdd_host_access_audit'));
  assert.ok(tool);
  assert.equal(tool.toolReferenceName, 'hostAccessAudit');
  assert.equal(tool.canBeReferencedInPrompt, true);
  assert.equal(tool.inputSchema.additionalProperties, false);
  assert.deepEqual(tool.inputSchema.required, ['audit']);
  assert.match(tool.modelDescription, /solo de lectura/i);
  assert.match(tool.modelDescription, /no concede permisos/i);
  assert.match(tool.modelDescription, /no .* escribe datos/i);
});
