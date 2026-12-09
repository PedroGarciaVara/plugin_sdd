const assert = require('node:assert/strict');
const test = require('node:test');
const {
  probeHostAccessRead,
  probeHostAccessWriteRollback,
} = require('../dist/tools/hostAccessFilesystemProbe');

const root = { id: 'plugin_sdd_v02', path: 'C:\\workspace\\plugin_sdd_v02' };

function missingError() {
  const error = new Error('missing');
  error.code = 'ENOENT';
  return error;
}

function createFilesystem({ failCleanup = false } = {}) {
  const files = new Set();
  const reads = [];
  const writes = [];
  return {
    files,
    reads,
    writes,
    readFile: async (path) => {
      reads.push(path);
      return Buffer.from('token=must-not-be-returned');
    },
    writeFile: async (path, _data, options) => {
      assert.equal(options.flag, 'wx');
      writes.push(path);
      if (files.has(path)) {
        const error = new Error('already exists');
        error.code = 'EEXIST';
        throw error;
      }
      files.add(path);
    },
    unlink: async (path) => {
      if (failCleanup) throw new Error('cleanup denied');
      if (!files.delete(path)) throw missingError();
    },
    access: async (path) => {
      if (!files.has(path)) throw missingError();
    },
  };
}

function context(filesystem, overrides = {}) {
  return {
    authorizedRoots: [root],
    agent: 'execute-agent',
    session: 'session-20260924-01',
    phase: 'T06-04',
    filesystem,
    ...overrides,
  };
}

test('reads an allowed path and never returns file content', async () => {
  const filesystem = createFilesystem();
  const result = await probeHostAccessRead({
    ...context(filesystem),
    readPath: 'C:/workspace/plugin_sdd_v02/src/tools/hostAccessAuditContract.ts',
  });

  assert.deepEqual(result, {
    result: 'pass',
    path: 'C:\\workspace\\plugin_sdd_v02\\src\\tools\\hostAccessAuditContract.ts',
    agent: 'execute-agent',
    session: 'session-20260924-01',
    phase: 'T06-04',
  });
  assert.equal(filesystem.reads.length, 1);
  assert.equal(Object.hasOwn(result, 'content'), false);
});

test('writes only inside the authorized root and rolls the file back', async () => {
  const filesystem = createFilesystem();
  const result = await probeHostAccessWriteRollback({
    ...context(filesystem),
    root,
  });

  assert.equal(result.result, 'pass');
  assert.equal(result.path, root.path);
  assert.equal(filesystem.writes.length, 1);
  assert.equal(filesystem.files.size, 0);
});

test('rejects an unauthorized root and a path outside authorized roots', async () => {
  const filesystem = createFilesystem();
  const unauthorizedRoot = { id: 'closed-project', path: 'C:\\workspace\\closed-project' };
  const writeResult = await probeHostAccessWriteRollback({
    ...context(filesystem),
    root: unauthorizedRoot,
  });
  const readResult = await probeHostAccessRead({
    ...context(filesystem),
    readPath: 'C:/workspace/closed-project/private.txt',
  });

  assert.equal(writeResult.result, 'fail');
  assert.equal(readResult.result, 'fail');
  assert.equal(filesystem.writes.length, 0);
  assert.equal(filesystem.reads.length, 0);
});

test('rejects cleanup failure instead of reporting a successful rollback', async () => {
  const filesystem = createFilesystem({ failCleanup: true });
  const result = await probeHostAccessWriteRollback({
    ...context(filesystem),
    root,
  });

  assert.equal(result.result, 'fail');
  assert.equal(filesystem.files.size, 1);
});

test('sanitizes path and execution metadata without retaining secrets or newlines', async () => {
  const filesystem = createFilesystem();
  const result = await probeHostAccessRead({
    ...context(filesystem, {
      agent: 'execute-agent\n token=agent-secret',
      session: 'session\npassword=session-secret',
      phase: 'T06-04\nBearer phase-secret',
    }),
    readPath: 'C:/workspace/plugin_sdd_v02/token=path-secret.txt',
  });

  assert.equal(result.result, 'pass');
  assert.doesNotMatch(JSON.stringify(result), /agent-secret|session-secret|phase-secret|path-secret|\n/);
  assert.match(result.path, /token=\[redacted\]/);
});