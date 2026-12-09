const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const packageJsonPath = path.join(__dirname, '..', 'package.json');
const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));

test('registers MCP runtime health tool in manifest and activation events', () => {
  const activationEvents = packageJson.activationEvents ?? [];
  assert.ok(
    activationEvents.includes('onLanguageModelTool:sdd_mcp_runtime_health_gate'),
    'activation event for sdd_mcp_runtime_health_gate must exist',
  );
  const tools = packageJson.contributes?.languageModelTools ?? [];
  const tool = tools.find((item) => item.name === 'sdd_mcp_runtime_health_gate');
  assert.ok(tool, 'language model tool sdd_mcp_runtime_health_gate must be declared');
  assert.equal(tool.toolReferenceName, 'mcpRuntimeHealthGate');
  assert.equal(tool.canBeReferencedInPrompt, true);
  assert.deepEqual(tool.inputSchema.required, ['project_name']);
  assert.equal(Object.hasOwn(tool.inputSchema.properties, 'local_path'), false,
    'el agente debe usar la raíz MCP-SDD configurada por el host');
  assert.match(tool.modelDescription, /panel Runtime MCP-SDD/i);
  assert.match(tool.modelDescription, /execution_status=completed/i);
});

test('registers the read-only host access audit surface in manifest and activation events', () => {
  const activationEvents = packageJson.activationEvents ?? [];
  assert.ok(
    activationEvents.includes('onLanguageModelTool:sdd_host_access_audit'),
    'activation event for sdd_host_access_audit must exist',
  );
  const tools = packageJson.contributes?.languageModelTools ?? [];
  const tool = tools.find((item) => item.name === 'sdd_host_access_audit');
  assert.ok(tool, 'language model tool sdd_host_access_audit must be declared');
  assert.equal(tool.toolReferenceName, 'hostAccessAudit');
  assert.equal(tool.canBeReferencedInPrompt, true);
  assert.equal(tool.inputSchema.additionalProperties, false);
  assert.deepEqual(tool.inputSchema.required, ['audit']);
  assert.match(tool.modelDescription, /solo de lectura/i);
  assert.match(tool.modelDescription, /no concede permisos/i);
});

test('declares runtime config contract in contributes.configuration', () => {
  const properties = packageJson.contributes?.configuration?.properties ?? {};
  for (const key of [
    'pluginSddV02.mcpSdd.pythonCommand',
    'pluginSddV02.mcpSdd.module',
    'pluginSddV02.mcpSdd.additionalArgs',
    'pluginSddV02.mcpSdd.repoPath',
    'pluginSddV02.mcpSdd.healthTimeoutMs',
    'pluginSddV02.mcpSdd.strictHealthGate',
  ]) {
    assert.ok(properties[key], `${key} must be declared in package.json configuration`);
  }
});

test('contributes MCP runtime configuration and read-only preflight commands', () => {
  const commands = packageJson.contributes?.commands ?? [];
  assert.ok(commands.some((item) => item.command === 'sdd.configureMcpRuntime'));
  assert.ok(commands.some((item) => item.command === 'sdd.runMcpRuntimePreflight'));
  assert.ok(commands.some((item) => item.command === 'sdd.mcpRuntime.refresh'));

  const runtimeView = (packageJson.contributes?.views?.pluginSddV02 ?? [])
    .find((item) => item.id === 'sdd.mcpRuntime');
  assert.ok(runtimeView, 'MCP-SDD configuration and preflight must be visible in the Activity Bar');
  assert.ok((packageJson.activationEvents ?? []).includes('onView:sdd.mcpRuntime'));
});
