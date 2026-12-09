const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const source = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'ui', 'requirementsLauncherView.ts'),
  'utf8',
);

test('defaults to the plugin project while keeping the runtime project available', () => {
  const refresh = source.match(/public async refresh\(\): Promise<void> \{([\s\S]*?)\n  \}/)?.[1];

  assert.ok(refresh, 'requirements launcher refresh implementation must exist');
  assert.match(refresh, /this\.candidates = folders\.map\(projectLocatorForWorkspace\)/);
  assert.match(refresh, /candidate\.project_name === 'plugin_sdd_v02'/);
  assert.match(refresh, /candidate\.project_name === 'mcp_sdd'/);
  assert.doesNotMatch(refresh, /resolveProject/);
});

test('requires an explicit SDD change before opening the flow', () => {
  assert.match(source, /showQuickPick\(/);
  assert.match(source, /this\.candidates\.map\(\(candidate\) => \(\{/);
  assert.match(source, /this\.selected = this\.candidates\.find\(/);
  assert.match(source, /this\.client\.listChanges\(candidate, correlation_id\)/);
  assert.match(source, /selectedChange \? \{ \.\.\.candidate, change_id: selectedChange\.change_id \}/);
  assert.match(source, /if \(selectedChange\) this\.requirementsView\.open\(this\.selected, correlation_id\)/);
  assert.match(source, /return \[projectItem, flowItem\]/);
});

test('defaults the MCP runtime path to the open mcp_sdd workspace folder', () => {
  assert.match(source, /const workspaceFolders = vscode\.workspace\.workspaceFolders \?\? \[\]/);
  assert.match(source, /workspaceFolders\.find\(\(folder\) => folder\.name === 'mcp_sdd'\)/);
  assert.match(source, /section === 'mcpSdd\.repoPath'/);
  assert.match(source, /discoverRuntimeRepoPath\(context, workspaceFolders, runtimeWorkspace\)/);
  assert.match(source, /path\.join\(path\.dirname\(folder\.uri\.fsPath\), 'mcp_sdd'\)/);
  assert.match(source, /pyproject\.toml/);
});
