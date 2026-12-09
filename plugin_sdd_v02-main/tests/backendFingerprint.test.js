const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { backendFingerprint } = require('../dist/runtime/backendFingerprint');

test('backend fingerprint changes with executable source and migrations, not bytecode caches', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdd-backend-fingerprint-'));
  try {
    fs.mkdirSync(path.join(root, 'src/mcp_sdd/__pycache__'), { recursive: true });
    fs.mkdirSync(path.join(root, 'alembic/versions'), { recursive: true });
    fs.writeFileSync(path.join(root, 'pyproject.toml'), '[project]\nname="mcp_sdd"\n');
    fs.writeFileSync(path.join(root, 'alembic.ini'), '[alembic]\n');
    fs.writeFileSync(path.join(root, 'src/mcp_sdd/server.py'), 'VERSION = 1\n');
    fs.writeFileSync(path.join(root, 'alembic/versions/0017.py'), 'revision = "0017"\n');
    const first = backendFingerprint(root);
    fs.writeFileSync(path.join(root, 'src/mcp_sdd/__pycache__/server.pyc'), 'cached');
    assert.equal(backendFingerprint(root), first);
    fs.writeFileSync(path.join(root, 'alembic/versions/0017.py'), 'revision = "0017b"\n');
    assert.notEqual(backendFingerprint(root), first);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
