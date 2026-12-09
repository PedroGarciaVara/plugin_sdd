const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { decideSddPermission } = require('../dist/runtime/permissionPolicy');

test('authorizes scoped ordinary operations without another human prompt', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdd-permissions-'));
  try {
    assert.equal(decideSddPermission({ kind: 'read', path: 'README.md' }, [root]).kind, 'approve-once');
    assert.equal(decideSddPermission({ kind: 'write', fileName: path.join(root, 'new', 'file.md') }, [root]).kind, 'approve-once');
    assert.equal(decideSddPermission({ kind: 'mcp', serverName: 'mcp-sdd', toolName: 'mcp-sdd-create_requirement' }, [root]).kind, 'approve-once');
    assert.equal(decideSddPermission({ kind: 'mcp', serverName: 'other', toolName: 'read', readOnly: true }, [root]).kind, 'approve-once');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('rejects shell, unsafe MCP, escaped paths and managed requests', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdd-permissions-'));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'sdd-permissions-outside-'));
  try {
    fs.symlinkSync(outside, path.join(root, 'escape'));
    const requests = [
      { kind: 'shell', fullCommandText: 'pwd' },
      { kind: 'mcp', serverName: 'other', toolName: 'write', readOnly: false },
      { kind: 'read', path: '../outside' },
      { kind: 'write', fileName: path.join(root, 'escape', 'file.md') },
      { kind: 'read', path: 'README.md', managedApprovalRequired: true },
      { kind: 'write', fileName: path.join(root, 'file.md'), requestSandboxBypass: true },
    ];
    for (const request of requests) assert.equal(decideSddPermission(request, [root]).kind, 'reject');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});
