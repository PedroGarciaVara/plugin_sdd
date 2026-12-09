const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { normalizeAgentSavePayload, parseAgentDocument, serializeAgentDocument, validateAgent } = require('../dist/agents/agentFrontmatter');

const agentsPath = path.join(__dirname, '..', 'com.github.copilot', 'agents');

test('el coordinador y las fases declaran delegación y MCP-SDD', () => {
  const parent = parseAgentDocument(fs.readFileSync(path.join(agentsPath, 'agent_plugin_sdd.agent.md'), 'utf8'));
  assert.deepEqual(parent.frontmatter.agents, ['sdd-requirements', 'sdd-task-plan', 'execute-agent', 'agent-test']);
  assert.ok(parent.frontmatter.tools.includes('mcp-sdd/resolve_project'));
  assert.ok(!parent.frontmatter.tools.includes('mcp-sdd/*'));
  assert.ok(!parent.frontmatter.tools.includes('mcp-sdd/record_human_validation'));
  for (const name of ['sdd-requirements', 'sdd-task-plan']) {
    const agent = parseAgentDocument(fs.readFileSync(path.join(agentsPath, `${name}.agent.md`), 'utf8')).frontmatter;
    assert.ok(agent.tools.includes('read'));
    assert.ok(agent.tools.includes('mcp-sdd/resolve_project'));
    assert.ok(!agent.tools.includes('mcp-sdd/*'));
    assert.ok(!agent.tools.includes('mcp-sdd/record_human_validation'));
    assert.deepEqual(agent.agents, []);
  }
});

test('el ejecutor declara acceso a código y herramientas MCP sin aprobación de especificaciones', () => {
  const executor = parseAgentDocument(fs.readFileSync(path.join(agentsPath, 'execute-agent.agent.md'), 'utf8')).frontmatter;
  for (const tool of ['read', 'edit', 'mcp-sdd/get_task_context', 'mcp-sdd/record_evidence']) {
    assert.ok(executor.tools.includes(tool), tool);
  }
  assert.ok(!executor.tools.includes('terminal'));
  assert.ok(!executor.tools.includes('mcp-sdd/approve_specification'));
  assert.ok(!executor.tools.includes('mcp-sdd/reject_specification'));
  assert.deepEqual(executor.agents, []);
});

test('rechaza listas YAML con indentación inconsistente', () => {
  const malformed = '---\nname: worker\ndescription: worker\ntools:\n   - read\n    - edit\nagents: []\n---\n';
  assert.throws(() => parseAgentDocument(malformed), /indentacion inconsistente/);
});

test('agents ausente hereda por defecto y agents vacío explícito se conserva', () => {
  const omitted = parseAgentDocument('---\nname: worker\ndescription: worker\n---\n');
  const explicitEmpty = parseAgentDocument('---\nname: worker\ndescription: worker\nagents: []\n---\n');
  const serializedEmpty = serializeAgentDocument(explicitEmpty.frontmatter, explicitEmpty.body);
  assert.deepEqual(omitted.frontmatter.agents, ['*']);
  assert.deepEqual(explicitEmpty.frontmatter.agents, []);
  assert.match(serializedEmpty, /^agents: \[\]$/m);
  assert.equal(validateAgent({ ...omitted.frontmatter, name: 'worker' }).valid, true);
});

test('normaliza y rechaza payloads de guardado', () => {
  const valid = normalizeAgentSavePayload({ agent: { name: '', description: '', model: '', tools: [], agents: [] }, body: '' });
  assert.equal(valid.valid, true);
  const invalid = normalizeAgentSavePayload({ agent: { name: 42, tools: ['agent', 1] }, body: undefined });
  assert.equal(invalid.valid, false);
  assert.match(invalid.errors.join(' '), /agent\.tools.*lista de textos/);
});
