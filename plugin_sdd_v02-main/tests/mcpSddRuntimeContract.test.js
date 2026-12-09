const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
  probeMcpSddRuntime,
  probeDeclaredMcpServers,
  resolveMcpSddRuntimeConfig,
  resolveMcpSddWorkspaceFallback,
  validateMcpSddRepoPath,
  validateMcpSddRuntimeSelection,
  diagnoseMcpAgentAccess,
  evaluateMcpSddCatalogAndDatabase,
  runCommand,
} = require('../dist/mcp/mcpSddRuntimeContract');

const requiredCatalogTools = ['project:resolve_project', 'spec:list_requirements'];

test('pure health evaluation keeps catalog and PostgreSQL healthy results separate', () => {
  const result = evaluateMcpSddCatalogAndDatabase({
    requiredToolMarkers: requiredCatalogTools,
    availableToolNames: requiredCatalogTools,
    database: { exitCode: 0, command: ['python', '-c', 'health probe'] },
  });

  assert.equal(result.ok, true);
  assert.equal(result.catalog.ok, true);
  assert.equal(result.database.status, 'verified_healthy');
  assert.deepEqual(result.blockers, []);
});

test('pure health evaluation does not infer PostgreSQL health from an available catalog', () => {
  const result = evaluateMcpSddCatalogAndDatabase({
    requiredToolMarkers: requiredCatalogTools,
    availableToolNames: requiredCatalogTools,
    database: { exitCode: 1, command: ['python', '-c', 'health probe'] },
  });

  assert.equal(result.catalog.ok, true);
  assert.equal(result.database.status, 'unverified');
  assert.equal(result.database.verified, false);
  assert.equal(result.ok, false);
  assert.deepEqual(result.blockers, ['runtime_db_unverified']);
});

test('pure health evaluation preserves a verified PostgreSQL failure independently', () => {
  const result = evaluateMcpSddCatalogAndDatabase({
    requiredToolMarkers: requiredCatalogTools,
    availableToolNames: requiredCatalogTools,
    database: { exitCode: 3, command: ['python', '-c', 'health probe'] },
  });

  assert.equal(result.catalog.ok, true);
  assert.equal(result.database.status, 'verified_unhealthy');
  assert.equal(result.database.ok, false);
  assert.deepEqual(result.blockers, ['runtime_db_unhealthy']);
});

test('pure health evaluation blocks a reachable database with an outdated Alembic schema', () => {
  const result = evaluateMcpSddCatalogAndDatabase({
    requiredToolMarkers: requiredCatalogTools,
    availableToolNames: requiredCatalogTools,
    database: { exitCode: 4, command: ['python', '-c', 'schema probe'] },
  });
  assert.equal(result.catalog.ok, true);
  assert.equal(result.database.status, 'schema_mismatch');
  assert.equal(result.database.ok, false);
  assert.equal(result.ok, false);
  assert.deepEqual(result.blockers, ['runtime_schema_mismatch']);
});

test('pure health evaluation reports an unavailable catalog without hiding database state', () => {
  const result = evaluateMcpSddCatalogAndDatabase({
    requiredToolMarkers: requiredCatalogTools,
    availableToolNames: [],
    database: { exitCode: null, command: ['python', '-c', 'health probe'] },
  });

  assert.equal(result.catalog.ok, false);
  assert.deepEqual(result.catalog.missingToolMarkers, requiredCatalogTools);
  assert.equal(result.database.status, 'unverified');
  assert.equal(result.ok, false);
  assert.deepEqual(result.blockers, ['runtime_contract_mismatch']);
});

test('pure health evaluation sanitizes command and diagnostic metadata', () => {
  const result = evaluateMcpSddCatalogAndDatabase({
    requiredToolMarkers: requiredCatalogTools,
    availableToolNames: requiredCatalogTools,
    database: {
      exitCode: 1,
      command: ['python', '-c', 'password=super-secret', '--token=token-secret'],
      stderr: 'dsn=postgresql://user:db-secret@localhost/db\nAuthorization: Bearer bearer-secret',
    },
  });

  assert.equal(result.database.command[2], '[redacted]');
  assert.equal(result.database.command[3], '[redacted]');
  assert.doesNotMatch(JSON.stringify(result), /super-secret|token-secret|db-secret|bearer-secret/);
  assert.match(result.database.diagnostics.stderr, /redacted/);
});

test('validates the MCP-SDD repository root before saving runtime settings', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-sdd-fixture-'));
  try {
    for (const relative of ['pyproject.toml', 'src/mcp_sdd/server.py', 'src/mcp_sdd/config.py']) {
      const file = path.join(root, relative);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, '');
    }
    assert.deepEqual(validateMcpSddRepoPath(root), []);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
  assert.deepEqual(validateMcpSddRepoPath(path.resolve(__dirname)), [
    'pyproject.toml',
    'src/mcp_sdd/server.py',
    'src/mcp_sdd/config.py',
  ]);
  assert.deepEqual(validateMcpSddRepoPath('relative/path'), ['absolute_path_required']);
});

test('sets the selected repository source directory in both Python probes', async () => {
  const environments = [];
  const result = await probeMcpSddRuntime({
    pythonCommand: 'python',
    moduleName: 'mcp_sdd.server',
    additionalArgs: [],
    repoPath: path.resolve(__dirname, '..', '..', 'mcp_sdd'),
    healthTimeoutMs: 5000,
    strictHealthGate: true,
    servers: [{
      id: 'mcp-sdd',
      command: 'python',
      transport: 'stdio',
      requiredTools: ['project:resolve_project'],
      timeoutMs: 5000,
      mandatory: true,
    }],
  }, async (_command, args, options) => {
    environments.push(options.env);
    return {
      exitCode: 0,
      stdout: args.includes('--list-tools') ? 'project:resolve_project' : '',
      stderr: '',
      timedOut: false,
    };
  });

  assert.equal(result.ok, true);
  assert.equal(environments.length, 2);
  for (const env of environments) {
    assert.equal(env.PYTHONPATH.split(path.delimiter)[0], path.join(path.resolve(__dirname, '..', '..', 'mcp_sdd'), 'src'));
  }
});

test('resolves runtime config from settings with stable defaults', () => {
  const source = {
    get: (key, defaultValue) => {
      const overrides = {
        'mcpSdd.pythonCommand': ' python ',
        'mcpSdd.module': ' mcp_sdd.server ',
        'mcpSdd.additionalArgs': ['--trace'],
        'mcpSdd.healthTimeoutMs': 9000,
        'mcpSdd.strictHealthGate': true,
      };
      return key in overrides ? overrides[key] : defaultValue;
    },
  };

  const config = resolveMcpSddRuntimeConfig(source);
  assert.equal(config.pythonCommand, 'python');
  assert.equal(config.moduleName, 'mcp_sdd.server');
  assert.deepEqual(config.additionalArgs, ['--trace']);
  assert.equal(config.healthTimeoutMs, 9000);
  assert.equal(config.strictHealthGate, true);
  assert.deepEqual(config.servers, [{
    id: 'mcp-sdd',
    command: 'python',
    cwd: undefined,
    transport: 'stdio',
    requiredTools: [
      'project:resolve_project',
      'project:register_project',
      'spec:create_requirement',
      'spec:update_requirement',
      'spec:get_requirement',
      'spec:list_requirements',
      'spec:create_specification',
      'spec:update_specification',
      'spec:get_specification',
      'design_task:create_task_plan',
      'design_task:get_task_plan',
      'design_task:create_task',
      'governance:approve_specification',
      'governance:approve_task_plan',
    ],
    timeoutMs: 9000,
    mandatory: true,
  }]);
});

test('resolves the unique MCP-SDD workspace root for legacy runtime configuration', () => {
  const config = resolveMcpSddRuntimeConfig({ get: (_key, defaultValue) => defaultValue });
  const workspaceFolders = [{
    name: 'mcp_sdd',
    uri: { fsPath: 'C:\\workspace\\mcp_sdd' },
  }];
  const resolved = resolveMcpSddWorkspaceFallback(config, workspaceFolders);

  assert.equal(resolved.repoPath, workspaceFolders[0].uri.fsPath);
  assert.equal(resolved.servers[0].cwd, workspaceFolders[0].uri.fsPath);
  assert.equal(resolved.declarationSource, 'legacy_fallback');
  assert.equal(resolveMcpSddWorkspaceFallback(config, [
    ...workspaceFolders,
    { name: 'mcp_sdd', uri: { fsPath: 'D:\\workspace\\mcp_sdd' } },
  ]).repoPath, undefined);
});

test('rejects explicit MCP-SDD server settings that override the selected runtime', () => {
  const repoPath = path.resolve(__dirname, '..', '..', 'mcp_sdd');
  const config = resolveMcpSddRuntimeConfig({
    get: (key, defaultValue) => {
      const overrides = {
        'mcpSdd.repoPath': repoPath,
        'mcpSdd.pythonCommand': 'python',
        'mcpSdd.servers': [{
          id: 'mcp-sdd',
          command: 'other-python',
          cwd: path.dirname(repoPath),
          requiredTools: ['project:resolve_project'],
          timeoutMs: 5000,
        }],
      };
      return key in overrides ? overrides[key] : defaultValue;
    },
  });

  assert.deepEqual(validateMcpSddRuntimeSelection(config, repoPath, 'python'), [
    'mcp_sdd_server_cwd_mismatch',
    'mcp_sdd_server_command_mismatch',
  ]);
});

test('normalizes declarative MCP server descriptors', () => {
  const config = resolveMcpSddRuntimeConfig({
    get: (key, defaultValue) => key === 'mcpSdd.servers' ? [
      {
        id: ' catalogo ',
        command: ' python ',
        cwd: ' C:\\workspace ',
        requiredTools: ['tools/list', ' tools/call '],
        timeoutMs: 2200,
        mandatory: false,
      },
    ] : defaultValue,
  });

  assert.deepEqual(config.servers, [{
    id: 'catalogo',
    command: 'python',
    cwd: 'C:\\workspace',
    transport: 'stdio',
    requiredTools: ['tools/list', 'tools/call'],
    timeoutMs: 2200,
    mandatory: false,
  }]);
});

test('diagnoses unequal agent access without exposing credentials', () => {
  const requiredTools = ['project:resolve_project', 'spec:get_specification'];
  const diagnostic = diagnoseMcpAgentAccess(
    'agent_plugin_sdd',
    'workspace-a',
    requiredTools,
    new Set(['project:resolve_project']),
  );

  assert.deepEqual(diagnostic, {
    agent: 'agent_plugin_sdd',
    workspace: 'workspace-a',
    required_tools: requiredTools,
    access: false,
    blocked_reason: 'missing_tools:spec:get_specification;workspace_inaccessible',
  });
  assert.equal(JSON.stringify(diagnostic).includes('password'), false);
});

test('allows an existing workspace folder distinct from the MCP runtime cwd', () => {
  const workspace = path.resolve('tests');
  const diagnostic = diagnoseMcpAgentAccess(
    'agent_plugin_sdd',
    workspace,
    [],
    new Set(),
    [path.resolve('src')],
  );

  assert.equal(diagnostic.access, true);
  assert.equal(diagnostic.blocked_reason, null);
});

test('probes every declaratively configured MCP server', async () => {
  const config = {
    pythonCommand: 'python',
    moduleName: 'mcp_sdd.server',
    additionalArgs: [],
    healthTimeoutMs: 5000,
    strictHealthGate: true,
    servers: [
      { id: 'required', command: 'python', transport: 'stdio', requiredTools: ['alpha'], timeoutMs: 5000, mandatory: true },
      { id: 'optional', command: 'python', transport: 'stdio', requiredTools: ['beta'], timeoutMs: 5000, mandatory: false },
    ],
  };
  const results = await probeDeclaredMcpServers(config, async (_command, args) => {
    const tool = args.includes('--list-tools') ? (args.includes('beta') ? 'beta' : 'alpha') : null;
    return args.includes('--list-tools') ? {
      exitCode: 0,
      stdout: tool,
      stderr: '',
      timedOut: false,
    } : {
      exitCode: 0,
      stdout: '',
      stderr: '',
      timedOut: false,
    };
  });

  assert.deepEqual(results.map((item) => item.id), ['required', 'optional']);
  assert.deepEqual(results.map((item) => item.mandatory), [true, false]);
});

test('runtime probe is strict, single-attempt and fails when required tools are missing', async () => {
  let calls = 0;
  const runner = async () => {
    calls += 1;
    return {
      exitCode: 0,
      stdout: 'project:register_project\n',
      stderr: '',
      timedOut: false,
    };
  };
  const result = await probeMcpSddRuntime(
    {
      pythonCommand: 'python',
      moduleName: 'mcp_sdd.server',
      additionalArgs: [],
      healthTimeoutMs: 5000,
      strictHealthGate: true,
    },
    runner,
  );

  assert.equal(calls, 1);
  assert.equal(result.ok, false);
  assert.equal(result.attempts, 1);
  assert.match(result.message, /required project tools are missing/i);
  assert.equal(result.status, 'sin tools requeridas');
  assert.deepEqual(result.blockers, ['runtime_contract_mismatch']);
  assert.equal(result.catalog.ok, false);
  assert.equal(result.database.status, 'unverified');
});

test('runtime probe requires DB verification and blocks when only catalog is available', async () => {
  let calls = 0;
  const runner = async (_command, args) => {
    calls += 1;
    if (args.includes('--list-tools')) {
      return {
        exitCode: 0,
        stdout: [
          'project:register_project',
          'project:resolve_project',
          'spec:create_requirement',
          'spec:update_requirement',
          'spec:get_requirement',
          'spec:list_requirements',
          'spec:create_specification',
          'spec:update_specification',
          'spec:get_specification',
          'design_task:create_task_plan',
          'design_task:get_task_plan',
          'design_task:create_task',
          'governance:approve_specification',
          'governance:approve_task_plan',
        ].join('\n'),
        stderr: '',
        timedOut: false,
      };
    }
    return {
      exitCode: 1,
      stdout: '',
      stderr: 'db probe import failed',
      timedOut: false,
    };
  };
  const result = await probeMcpSddRuntime(
    {
      pythonCommand: 'python',
      moduleName: 'mcp_sdd.server',
      additionalArgs: [],
      healthTimeoutMs: 5000,
      strictHealthGate: true,
    },
    runner,
  );

  assert.equal(calls, 2);
  assert.equal(result.ok, false);
  assert.equal(result.attempts, 1);
  assert.equal(result.catalog.ok, true);
  assert.equal(result.database.status, 'unverified');
  assert.equal(result.database.verified, false);
  assert.equal(result.status, 'incompleto');
  assert.deepEqual(result.blockers, ['runtime_db_unverified']);
  assert.match(result.message, /catalog is available, but PostgreSQL health is not verified/i);
});

test('runtime probe passes only when catalog and PostgreSQL health are both verified', async () => {
  const runner = async (_command, args) => {
    if (args.includes('--list-tools')) {
      return {
        exitCode: 0,
        stdout: [
          'project:register_project',
          'project:resolve_project',
          'spec:create_requirement',
          'spec:update_requirement',
          'spec:get_requirement',
          'spec:list_requirements',
          'spec:create_specification',
          'spec:update_specification',
          'spec:get_specification',
          'design_task:create_task_plan',
          'design_task:get_task_plan',
          'design_task:create_task',
          'governance:approve_specification',
          'governance:approve_task_plan',
        ].join('\n'),
        stderr: '',
        timedOut: false,
      };
    }
    return {
      exitCode: 0,
      stdout: '',
      stderr: '',
      timedOut: false,
    };
  };
  const result = await probeMcpSddRuntime(
    {
      pythonCommand: 'python',
      moduleName: 'mcp_sdd.server',
      additionalArgs: [],
      healthTimeoutMs: 5000,
      strictHealthGate: true,
    },
    runner,
  );

  assert.equal(result.ok, true);
  assert.equal(result.catalog.ok, true);
  assert.equal(result.database.status, 'verified_healthy');
  assert.equal(result.database.verified, true);
  assert.equal(result.database.ok, true);
  assert.equal(result.status, 'sano');
  assert.deepEqual(result.blockers, []);
  assert.match(result.message, /catalog and PostgreSQL health are verified/i);
});

test('runtime probe accepts a JSON-RPC tools/list response', async () => {
  const result = await probeMcpSddRuntime({
    pythonCommand: 'python',
    moduleName: 'mcp_sdd.server',
    additionalArgs: [],
    healthTimeoutMs: 5000,
    strictHealthGate: true,
    servers: [{
      id: 'catalogo',
      command: 'python',
      transport: 'stdio',
      requiredTools: ['alpha'],
      timeoutMs: 5000,
      mandatory: true,
    }],
  }, async (_command, args) => args.includes('--list-tools') ? {
    exitCode: 0,
    stdout: JSON.stringify({ result: { tools: [{ name: 'alpha' }] } }),
    stderr: '',
    timedOut: false,
  } : {
    exitCode: 0,
    stdout: '',
    stderr: '',
    timedOut: false,
  });

  assert.equal(result.ok, true);
  assert.deepEqual(result.catalog.requiredToolMarkers, ['alpha']);
});

test('runtime probe reports timeout without retries', async () => {
  let calls = 0;
  const runner = async () => {
    calls += 1;
    return {
      exitCode: null,
      stdout: '',
      stderr: '',
      timedOut: true,
    };
  };

  const result = await probeMcpSddRuntime(
    {
      pythonCommand: 'python',
      moduleName: 'mcp_sdd.server',
      additionalArgs: [],
      healthTimeoutMs: 1000,
      strictHealthGate: true,
    },
    runner,
  );

  assert.equal(calls, 1);
  assert.equal(result.ok, false);
  assert.deepEqual(result.blockers, ['runtime_timeout']);
  assert.equal(result.status, 'caído');
  assert.equal(result.attempts, 1);
  assert.equal(result.database.status, 'unverified');
});

test('runtime probe reports startup failure without retries', async () => {
  const result = await probeMcpSddRuntime(
    {
      pythonCommand: 'python',
      moduleName: 'mcp_sdd.server',
      additionalArgs: [],
      healthTimeoutMs: 1000,
      strictHealthGate: true,
    },
    async () => ({
      exitCode: 2,
      stdout: '',
      stderr: 'boom',
      timedOut: false,
    }),
  );

  assert.equal(result.ok, false);
  assert.deepEqual(result.blockers, ['runtime_unavailable']);
  assert.equal(result.status, 'no cargado');
  assert.equal(result.attempts, 1);
  assert.equal(result.database.status, 'unverified');
});

test('optional cross-repo probe can execute python -m mcp_sdd.server --list-tools', async (t) => {
  const mcpRepoPath = path.resolve(__dirname, '..', '..', '..', 'mcp_sdd');
  const pythonCommand = process.platform === 'win32'
    ? path.join(mcpRepoPath, '.venv', 'Scripts', 'python.exe')
    : path.join(mcpRepoPath, '.venv', 'bin', 'python');
  if (!fs.existsSync(path.join(mcpRepoPath, 'src', 'mcp_sdd', 'server.py'))
    || !fs.existsSync(pythonCommand)) {
    t.skip('mcp_sdd repository or its virtual environment is not installed');
    return;
  }
  const result = await probeMcpSddRuntime({
    pythonCommand,
    moduleName: 'mcp_sdd.server',
    additionalArgs: [],
    repoPath: mcpRepoPath,
    healthTimeoutMs: 20000,
    strictHealthGate: true,
  }, runCommand);

  assert.equal(result.catalog.ok, true);
  assert.ok(
    ['verified_healthy', 'verified_unhealthy', 'schema_mismatch', 'unverified'].includes(result.database.status),
  );
  if (result.database.status === 'verified_healthy') {
    assert.equal(result.ok, true);
    assert.deepEqual(result.blockers, []);
  } else {
    assert.equal(result.ok, false);
    assert.ok(result.blockers.length > 0);
  }
  assert.equal(result.attempts, 1);
  assert.ok(result.command.join(' ').includes('mcp_sdd.server'));
});
