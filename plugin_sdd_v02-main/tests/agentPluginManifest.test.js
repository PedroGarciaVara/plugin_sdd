const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { parseAgentDocument } = require('../dist/agents/agentFrontmatter');
const {
  buildSessionPaths, buildSddSessionConfig, loadSddAgents, REQUIRED_AGENTS,
  environmentForAgentRuntime, sddSessionAllowedTools, validateAllowedExternalTools, verifySddSessionCapabilities,
} = require('../dist/runtime/sddSessionConfig');
const { verifyReleaseIntegrity } = require('../dist/runtime/releaseIntegrity');

const root = path.join(__dirname, '..');

test('release manifest ties both packages to the same immutable assets', () => {
  const plugin = JSON.parse(fs.readFileSync(path.join(root, 'plugin.json'), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'release-manifest.json'), 'utf8'));
  assert.equal(plugin.$schema, 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json');
  assert.equal(plugin.name, 'plugin-sdd-v02');
  assert.equal(verifyReleaseIntegrity(root).agentPluginVersion, plugin.version);
  assert.ok(Object.keys(manifest.assets).includes('skills/sdd-session/SKILL.md'));
  for (const [relative, digest] of Object.entries(manifest.assets)) {
    const file = path.join(root, relative);
    assert.ok(fs.statSync(file).isFile(), relative);
    assert.equal(createHash('sha256').update(fs.readFileSync(file)).digest('hex'), digest);
  }
});

test('release integrity accepts the README casing normalized by vsce and rejects changed bytes', () => {
  const packaged = fs.mkdtempSync(path.join(os.tmpdir(), 'sdd-vsix-readme-'));
  try {
    const content = 'Documented SDD configuration';
    const name = 'plugin-sdd-v02';
    fs.writeFileSync(path.join(packaged, 'package.json'), JSON.stringify({ name, version: '1.0.0' }));
    fs.writeFileSync(path.join(packaged, 'plugin.json'), JSON.stringify({ name, version: '1.0.0' }));
    fs.writeFileSync(path.join(packaged, 'readme.md'), content);
    fs.writeFileSync(path.join(packaged, 'release-manifest.json'), JSON.stringify({ schemaVersion: 1,
      extension: { name, version: '1.0.0' }, agentPlugin: { name, version: '1.0.0' },
      assets: { 'README.md': createHash('sha256').update(content).digest('hex') },
    }));
    assert.equal(verifyReleaseIntegrity(packaged).extensionVersion, '1.0.0');
    fs.writeFileSync(path.join(packaged, 'readme.md'), 'changed');
    assert.throws(() => verifyReleaseIntegrity(packaged), /ausente o modificado/);
  } finally { fs.rmSync(packaged, { recursive: true, force: true }); }
});

test('every packaged SDD agent has a valid source and resolvable local references', () => {
  for (const name of REQUIRED_AGENTS) {
    const file = path.join(root, 'com.github.copilot', 'agents', `${name}.agent.md`);
    const source = fs.readFileSync(file, 'utf8');
    const parsed = parseAgentDocument(source);
    assert.equal(parsed.frontmatter.name, name);
    assert.ok(parsed.body.trim());
    assert.equal(parsed.frontmatter.model, undefined, 'do not pin unverified model IDs');
    for (const match of source.matchAll(/\]\((\.{1,2}\/[^)]*)\)/g)) {
      assert.ok(fs.existsSync(path.resolve(path.dirname(file), match[1])), `${name}: broken link ${match[1]}`);
    }
  }
  assert.equal(fs.existsSync(path.join(root, 'com.github.copilot', 'agents', 'orquestador.agent.md')), false);
});

test('session paths preserve extra workspace roots and open plugin discovery', () => {
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'sdd-root-'));
  try {
    const paths = buildSessionPaths(root, [root, other], [other], [other]);
    assert.equal(paths.workingDirectory, root);
    assert.deepEqual(paths.additionalDirectories, [other]);
    assert.deepEqual(paths.pluginDirectories, [root, other]);
    assert.deepEqual(paths.skillDirectories, [path.join(root, 'skills'), other]);
    assert.throws(() => buildSessionPaths(root, [root], ['/missing/sdd-plugin'], []), /inexistente/);
  } finally { fs.rmSync(other, { recursive: true, force: true }); }
});

test('agent overlays take precedence without modifying bundled agents', () => {
  const overlay = fs.mkdtempSync(path.join(os.tmpdir(), 'sdd-agents-'));
  try {
    const original = loadSddAgents(root);
    fs.writeFileSync(path.join(overlay, 'sdd-requirements.agent.md'),
      '---\nname: sdd-requirements\ndescription: Requisitos personalizados\ntools: [read]\nagents: []\n---\n\nInstrucción personalizada.\n');
    const loaded = loadSddAgents(root, overlay);
    assert.equal(loaded.length, original.length);
    assert.equal(loaded.find((agent) => agent.name === 'sdd-requirements').description, 'Requisitos personalizados');
    assert.notEqual(original.find((agent) => agent.name === 'sdd-requirements').description, 'Requisitos personalizados');
    assert.ok(loaded.every((agent) => agent.skills.includes('sdd-session')));
  } finally { fs.rmSync(overlay, { recursive: true, force: true }); }
});

test('SDK prompts keep SDD roles without requiring VS Code-only tools', () => {
  const agents = loadSddAgents(root);
  assert.equal(agents.length, REQUIRED_AGENTS.length);
  for (const agent of agents) {
    assert.match(agent.prompt, /Contrato de la sesión SDK/);
    assert.doesNotMatch(agent.prompt, /#(?:mcpRuntimeHealthGate|writeAgentRecord|prepareCredentialInjection|hostAccessAudit)|sdd_host_access_audit/);
    assert.doesNotMatch(agent.prompt, /context-memory-policy\.md/);
    assert.match(agent.prompt, /MCP-SDD/);
  }
});

test('SDK roles enforce separate tool catalogs and never expose human decisions', () => {
  const agents = loadSddAgents(root);
  const byName = Object.fromEntries(agents.map(agent => [agent.name, agent]));
  for (const agent of agents) {
    assert.ok(Array.isArray(agent.tools) && agent.tools.length > 0, agent.name);
    assert.ok(agent.tools.includes('rg'), `${agent.name} must have the workspace search tool`);
    assert.ok(!agent.tools.includes('mcp-sdd-record_human_validation'), agent.name);
    assert.ok(!agent.tools.includes('mcp-sdd-approve_requirement'), agent.name);
    assert.ok(!agent.tools.includes('mcp-sdd-accept_final_validation'), agent.name);
    assert.ok(agent.tools.includes('mcp-sdd-resolve_project'), agent.name);
  }
  assert.ok(byName.agent_plugin_sdd.tools.includes('task'));
  assert.ok(!byName.agent_plugin_sdd.tools.includes('mcp-sdd-create_requirement'));
  assert.ok(byName['sdd-requirements'].tools.includes('mcp-sdd-create_requirement'));
  assert.ok(!byName['sdd-requirements'].tools.includes('mcp-sdd-create_task_plan'));
  assert.ok(byName['sdd-task-plan'].tools.includes('mcp-sdd-create_task_plan'));
  assert.ok(!byName['sdd-task-plan'].tools.includes('mcp-sdd-create_archive_record'));
  assert.ok(byName['execute-agent'].tools.includes('mcp-sdd-create_verification_report'));
  assert.ok(!byName['execute-agent'].tools.includes('mcp-sdd-approve_specification'));
  const paths = buildSessionPaths(root, [root], [], []);
  const config = buildSddSessionConfig(paths, {
    repoPath: root, pythonCommand: 'python', moduleName: 'mcp_sdd.server',
    additionalArgs: [], healthTimeoutMs: 15000,
  }, agents);
  const guard = config.hooks.onPreToolUse;
  assert.equal(guard({ toolName: 'mcp-sdd-record_human_validation' }).permissionDecision, 'deny');
  assert.equal(guard({ toolName: 'mcp-sdd-approve_requirement' }).permissionDecision, 'deny');
  assert.equal(guard({ toolName: 'mcp-sdd-accept_final_validation' }).permissionDecision, 'deny');
  assert.equal(guard({ toolName: 'mcp-sdd-resolve_project' }), undefined);
  assert.equal(guard({ toolName: 'some-unconfigured-plugin-tool' }).permissionDecision, 'deny');
  assert.equal(guard({ toolName: 'bash' }).permissionDecision, 'deny');
  assert.equal(config.mcpServers['mcp-sdd'].tools.includes('*'), false);
  assert.deepEqual(config.availableTools, sddSessionAllowedTools(agents));
  assert.ok(config.availableTools.includes('task') && config.availableTools.includes('edit'));
  assert.ok(config.availableTools.includes('rg'));
  const withRegistryTool = buildSddSessionConfig(paths, {
    repoPath: root, pythonCommand: 'python', moduleName: 'mcp_sdd.server',
    additionalArgs: [], healthTimeoutMs: 15000,
  }, agents, { includeRegistrySearch: true });
  assert.ok(withRegistryTool.availableTools.includes('sdd_registry_search'));
});

test('external allowlist accepts exact names and rejects wildcard, duplicate and shadowed names', () => {
  assert.deepEqual(validateAllowedExternalTools(['vendor_lookup', 'acme:query']), ['vendor_lookup', 'acme:query']);
  for (const value of [
    ['*'], ['vendor_*'], ['vendor_lookup', 'vendor_lookup'], ['view'], ['rg'],
    ['mcp-sdd-resolve_project'], ['bash'],
  ]) assert.throws(() => validateAllowedExternalTools(value));
  const agents = loadSddAgents(root, undefined, ['vendor_lookup']);
  assert.ok(agents.every(agent => agent.tools.includes('vendor_lookup')));
  const config = buildSddSessionConfig(buildSessionPaths(root, [root], [], []), {
    repoPath: root, pythonCommand: 'python', moduleName: 'mcp_sdd.server',
    additionalArgs: [], healthTimeoutMs: 15000,
  }, agents, { allowedExternalTools: ['vendor_lookup'] });
  assert.ok(config.availableTools.includes('vendor_lookup'));
});

test('isolated check tool is available only in the execute role when configured', () => {
  const agents = loadSddAgents(root, undefined, [], true);
  assert.deepEqual(agents.filter(agent => agent.tools.includes('sdd_execute_check')).map(agent => agent.name), ['execute-agent']);
  const config = buildSddSessionConfig(buildSessionPaths(root, [root], [], []), {
    repoPath: root, pythonCommand: 'python', moduleName: 'mcp_sdd.server',
    additionalArgs: [], healthTimeoutMs: 15000,
  }, agents);
  assert.ok(config.availableTools.includes('sdd_execute_check'));
  assert.throws(() => validateAllowedExternalTools(['sdd_execute_check']));
});

test('agent runtime and MCP child environments exclude host-only credentials', () => {
  const env = environmentForAgentRuntime({
    MCP_SDD_HOST_DATABASE_URL: 'host-db-secret', MCP_SDD_HOST_USER_ID: 'host-user-secret',
    DATABASE_URL: 'agent-db-url', PATH: '/bin',
  });
  assert.deepEqual(env, { DATABASE_URL: 'agent-db-url', PATH: '/bin' });
});

test('shared capability gate rejects resumed sessions with shadowed skill or altered role tools', () => {
  const agents = loadSddAgents(root);
  const mcpToolNames = [...new Set(agents.flatMap(agent => agent.tools)
    .filter(name => name.startsWith('mcp-sdd-')).map(name => name.slice('mcp-sdd-'.length)))];
  const snapshot = {
    agents: agents.map(agent => ({ name: agent.name, skills: agent.skills, tools: agent.tools })),
    skills: [{ name: 'sdd-session', enabled: true,
      path: path.join(root, 'skills', 'sdd-session', 'SKILL.md'), pluginName: 'plugin-sdd-v02' }],
    plugins: [{ name: 'plugin-sdd-v02', enabled: true, version: '2.0.0' }],
    mcpTools: mcpToolNames.map(name => ({ name })),
    activeTools: [...new Set(agents.flatMap(agent => agent.tools))].map(name => name.startsWith('mcp-sdd-')
      ? { name: name.slice('mcp-sdd-'.length), mcpServerName: 'mcp-sdd', mcpToolName: name.slice('mcp-sdd-'.length) }
      : { name }),
    currentAgent: REQUIRED_AGENTS[0],
  };
  const expected = { extensionPath: root, pluginVersion: '2.0.0', mcpToolNames, agents,
    sessionAllowedTools: sddSessionAllowedTools(agents) };
  assert.doesNotThrow(() => verifySddSessionCapabilities(snapshot, expected));
  assert.throws(() => verifySddSessionCapabilities({ ...snapshot,
    skills: [{ ...snapshot.skills[0], pluginName: 'other-plugin' }],
  }, expected), /sombreada/);
  assert.throws(() => verifySddSessionCapabilities({ ...snapshot,
    skills: [...snapshot.skills, { ...snapshot.skills[0] }],
  }, expected), /duplicada/);
  const changedAgents = snapshot.agents.map(agent => ({ ...agent,
    tools: agent.name === REQUIRED_AGENTS[0] ? [...agent.tools, 'unexpected-tool'] : agent.tools,
  }));
  assert.throws(() => verifySddSessionCapabilities({ ...snapshot, agents: changedAgents }, expected), /lista de herramientas/);
  assert.throws(() => verifySddSessionCapabilities({ ...snapshot,
    mcpTools: [...snapshot.mcpTools, { name: 'unlisted_tool' }],
  }, expected), /fuera de la allowlist/);
  assert.throws(() => verifySddSessionCapabilities({ ...snapshot,
    activeTools: [...snapshot.activeTools, { name: 'external-plugin-action' }],
  }, expected), /tools fuera de la allowlist global/);
  assert.throws(() => verifySddSessionCapabilities({ ...snapshot, activeTools: null }, expected), /no devolvió metadata/);
});

test('MCP catalog comparison strips server prefixes and still requires exact unique tool sets', () => {
  const agents = loadSddAgents(root);
  const snapshot = {
    agents: agents.map(agent => ({ name: agent.name, skills: agent.skills, tools: agent.tools })),
    skills: [{ name: 'sdd-session', enabled: true,
      path: path.join(root, 'skills', 'sdd-session', 'SKILL.md'), pluginName: 'plugin-sdd-v02' }],
    plugins: [{ name: 'plugin-sdd-v02', enabled: true, version: '2.0.0' }],
    mcpTools: [{ name: 'resolve_project' }],
    activeTools: [...new Set(agents.flatMap(agent => agent.tools))].map(name => name.startsWith('mcp-sdd-')
      ? { name: name.slice('mcp-sdd-'.length), mcpServerName: 'mcp-sdd', mcpToolName: name.slice('mcp-sdd-'.length) }
      : { name }),
    currentAgent: REQUIRED_AGENTS[0],
  };
  const expected = { extensionPath: root, pluginVersion: '2.0.0', agents,
    sessionAllowedTools: sddSessionAllowedTools(agents) };
  assert.doesNotThrow(() => verifySddSessionCapabilities(snapshot, {
    ...expected, mcpToolNames: ['project:resolve_project'],
  }));
  assert.throws(() => verifySddSessionCapabilities(snapshot, {
    ...expected, mcpToolNames: ['project:resolve_project', 'requirements:create_requirement'],
  }), /Herramientas MCP-SDD ausentes/);
  assert.throws(() => verifySddSessionCapabilities({ ...snapshot,
    mcpTools: [...snapshot.mcpTools, { name: 'extra_tool' }],
  }, { ...expected, mcpToolNames: ['project:resolve_project'] }), /fuera de la allowlist/);
  assert.throws(() => verifySddSessionCapabilities(snapshot, {
    ...expected, mcpToolNames: ['project:resolve_project', 'other:resolve_project'],
  }), /duplicados o colisionados/);
  assert.throws(() => verifySddSessionCapabilities({ ...snapshot,
    mcpTools: [...snapshot.mcpTools, { name: 'resolve_project' }],
  }, { ...expected, mcpToolNames: ['project:resolve_project'] }), /nombres de tools duplicados/);
});

test('Agent Plugin owns Copilot agents and skill; VSIX contributes instructions and MCP provider', () => {
  const extension = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(extension.contributes.chatAgents, undefined);
  assert.equal(extension.contributes.chatSkills, undefined);
  assert.ok(REQUIRED_AGENTS.every(name => fs.existsSync(path.join(root,
    'com.github.copilot', 'agents', `${name}.agent.md`))));
  assert.ok(fs.existsSync(path.join(root, 'skills/sdd-session/SKILL.md')));
  assert.ok(extension.contributes.chatInstructions.some((entry) => entry.path === './instructions/sdd.instructions.md'));
  assert.ok(extension.contributes.mcpServerDefinitionProviders.some((entry) => entry.id === 'pluginSddV02.mcpSdd'));
  assert.ok(extension.activationEvents.includes('onCommand:sdd.approvals.configureHostDatabase'));
  assert.ok(extension.activationEvents.includes('onCommand:sdd.approvals.clearHostDatabase'));
  assert.ok(extension.contributes.commands.some((entry) => entry.command === 'sdd.approvals.configureHostDatabase'
    && entry.title === 'SDD: Configurar conexión BD del host'));
  assert.ok(extension.contributes.commands.some((entry) => entry.command === 'sdd.approvals.clearHostDatabase'
    && entry.title === 'SDD: Borrar conexión BD del host'));
});

test('author preflight keeps raw MCP discovery distinct from effective read-only tools', () => {
  const { testAuthorSession } = require('../dist/runtime/testAuthorSession');
  const agents = loadSddAgents(root);
  const config = testAuthorSession({ customAgents: agents, mcpServers: {} },
    { project_name: 'p', change_id: 'c' }, root, {}, () => {});
  const snapshot = {
    agents: config.customAgents.map(agent => ({ name: agent.name, skills: agent.skills, tools: agent.tools })),
    skills: [{ name: 'sdd-session', enabled: true, path: path.join(root,'skills','sdd-session','SKILL.md'), pluginName: 'plugin-sdd-v02' }],
    plugins: [{ name: 'plugin-sdd-v02', enabled: true, version: 'test' }],
    currentAgent: 'agent-test',
    mcpTools: [{ name: 'resolve_project' }, { name: 'propose_task_test' }],
    activeTools: config.availableTools.map(name => ({ name })),
  };
  const expected = { extensionPath: root, currentAgent: 'agent-test', pluginVersion: 'test',
    agents: config.customAgents, sessionAllowedTools: config.availableTools,
    mcpToolNames: ['project:resolve_project','design_task:propose_task_test'] };
  assert.doesNotThrow(() => verifySddSessionCapabilities(snapshot, expected));
  assert.throws(() => verifySddSessionCapabilities({ ...snapshot,
    activeTools: [...snapshot.activeTools, { name: 'mcp-sdd-propose_task_test' }],
  }, expected), /tools fuera de la allowlist global/);
});
