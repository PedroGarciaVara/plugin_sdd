const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { createStdioCaller } = require('../dist/mcp/requirementsMcpClient');

const backend = path.resolve(__dirname, '..', '..', '..', 'mcp_sdd');
const python = path.join(backend, '.venv', 'bin', 'python');
const childrenPath = `/proc/${process.pid}/task/${process.pid}/children`;

test('official MCP stdio client reuses one child across read calls and closes it',
  { skip: !fs.existsSync(python) || !fs.existsSync(childrenPath) }, async () => {
    const caller = createStdioCaller({
      pythonCommand: python,
      moduleName: 'mcp_sdd.server',
      additionalArgs: [],
      repoPath: backend,
      healthTimeoutMs: 15000,
      strictHealthGate: true,
    });
    const children = () => fs.readFileSync(childrenPath, 'utf8').trim().split(/\s+/).filter(Boolean);
    try {
      const first = await caller('resolve_project', { project_name: 'sdd-persistent-smoke-not-found' });
      assert.ok(first);
      const firstChildren = children();
      assert.equal(firstChildren.length, 1);
      const second = await caller('resolve_project', { project_name: 'sdd-persistent-smoke-not-found' });
      assert.ok(second);
      assert.deepEqual(children(), firstChildren);
    } finally {
      await caller.dispose();
    }
    assert.deepEqual(children(), []);
  });
