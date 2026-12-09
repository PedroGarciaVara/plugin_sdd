const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const manifestPath = path.join(__dirname, '..', 'package.json');
const launchPath = path.join(__dirname, '..', '.vscode', 'launch.json');

test('all SDD wrapper views share one Activity Bar container', () => {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const containers = manifest.contributes?.viewsContainers?.activitybar ?? [];
  assert.equal(containers.length, 1);

  const [container] = containers;
  assert.equal(container.id, 'pluginSddV02');
  assert.deepEqual(
    (manifest.contributes?.views?.[container.id] ?? []).map((view) => view.id),
    ['sdd.credentials', 'sdd.agents', 'sdd.sessions', 'sdd.agentLog', 'sdd.mcpRuntime', 'sdd.requirements'],
  );
});

test('release manifest keeps the extension identity and current version', () => {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const release = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'release-manifest.json'), 'utf8'));
  assert.equal(manifest.publisher, 'local');
  assert.equal(manifest.name, 'plugin-sdd-v02');
  assert.equal(manifest.version, release.extension.version);
});

test('Development Host uses an isolated extensions directory', () => {
  const launch = JSON.parse(fs.readFileSync(launchPath, 'utf8'));
  const [configuration] = launch.configurations;
  assert.ok(configuration, 'Run Extension configuration is required');
  assert.ok(
    configuration.args?.includes('--extensionDevelopmentPath=${workspaceFolder}'),
    'Development Host must launch this workspace extension',
  );
  assert.ok(
    configuration.args?.includes('--extensions-dir=${workspaceFolder}/.vscode/dev-extensions'),
    'Development Host must not scan the user extensions directory',
  );
});
