const assert = require('node:assert/strict');
const test = require('node:test');
const {
  recalculateHostAccessRoots,
  isWindowsPathWithinRoot,
} = require('../dist/tools/hostAccessAuditContract');

const workspaceFolders = [
  { name: 'plugin_sdd_v02', uri: { fsPath: 'C:/Workspace/plugin_sdd_v02' } },
  { name: 'mcp_sdd', uri: { fsPath: 'c:\\Workspace\\mcp_sdd' } },
];

test('derives separate open and authorized roots for a multi-root workspace', () => {
  const result = recalculateHostAccessRoots(workspaceFolders);

  assert.deepEqual(result.openRoots, [
    { id: 'plugin_sdd_v02', path: 'C:\\Workspace\\plugin_sdd_v02' },
    { id: 'mcp_sdd', path: 'c:\\Workspace\\mcp_sdd' },
  ]);
  assert.deepEqual(result.authorizedRoots, result.openRoots);
  assert.notEqual(result.authorizedRoots, result.openRoots);
});

test('marks configured cwd outside the workspace as root_not_opened without authorizing it', () => {
  const result = recalculateHostAccessRoots(workspaceFolders, 'C:/Workspace/closed-project');

  assert.equal(result.configuredCwd, 'C:\\Workspace\\closed-project');
  assert.equal(result.configuredCwdCanonical, 'c:\\workspace\\closed-project');
  assert.equal(result.configuredCwdStatus, 'root_not_opened');
  assert.deepEqual(result.authorizedRoots, result.openRoots);
});

test('does not resolve relative cwd or candidates against the process directory', () => {
  const result = recalculateHostAccessRoots(workspaceFolders, 'plugin_sdd_v02', ['src/tools']);

  assert.equal(result.configuredCwdStatus, 'root_not_opened');
  assert.deepEqual(result.unauthorizedCandidates, [{
    path: 'src\\tools',
    canonicalPath: 'src\\tools',
    status: 'root_not_opened',
    reason: 'root_not_opened',
  }]);
});

test('compares Windows paths case-insensitively and across slash styles', () => {
  const result = recalculateHostAccessRoots(workspaceFolders, 'C:\\WORKSPACE\\PLUGIN_SDD_V02\\src');

  assert.equal(result.configuredCwdStatus, 'authorized');
  assert.equal(isWindowsPathWithinRoot('C:/WORKSPACE/PLUGIN_SDD_V02/src', 'c:\\workspace\\plugin_sdd_v02'), true);
  assert.equal(isWindowsPathWithinRoot('C:/Workspace/plugin_sdd_v02-other', 'C:/Workspace/plugin_sdd_v02'), false);
});

test('keeps sibling roots as unauthorized candidates', () => {
  const result = recalculateHostAccessRoots(workspaceFolders, null, [
    'C:/Workspace/mcp_sdd_copy',
    'C:/Workspace/plugin_sdd_v02/../mcp_sdd_copy',
    'C:/Workspace/mcp_sdd/src',
  ]);

  assert.deepEqual(result.unauthorizedCandidates, [
    {
      path: 'C:\\Workspace\\mcp_sdd_copy',
      canonicalPath: 'c:\\workspace\\mcp_sdd_copy',
      status: 'root_not_opened',
      reason: 'root_not_opened',
    },
  ]);
});