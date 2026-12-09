import { spawn } from 'node:child_process';
import { accessSync, constants, existsSync } from 'node:fs';
import { delimiter, isAbsolute, join, resolve } from 'node:path';

export interface McpSddRuntimeConfig {
  readonly pythonCommand: string;
  readonly moduleName: string;
  readonly additionalArgs: readonly string[];
  readonly repoPath?: string;
  readonly healthTimeoutMs: number;
  readonly strictHealthGate: boolean;
  readonly servers: readonly McpServerDescriptor[];
  readonly declarationSource: 'declarative' | 'legacy_fallback';
  readonly configurationError: string | null;
}

export interface McpServerDescriptor {
  readonly id: string;
  readonly command: string;
  readonly cwd?: string;
  readonly transport: 'stdio';
  readonly requiredTools: readonly string[];
  readonly timeoutMs: number;
  readonly mandatory: boolean;
}

export interface McpAgentAccessDiagnostic {
  readonly agent: string;
  readonly workspace: string;
  readonly required_tools: readonly string[];
  readonly access: boolean;
  readonly blocked_reason: string | null;
}

export interface McpDeclaredServerProbe {
  readonly id: string;
  readonly mandatory: boolean;
  readonly result: McpSddRuntimeProbeResult;
}

export interface McpSddRuntimeProbeResult {
  readonly ok: boolean;
  readonly checked_at: string;
  readonly message: string;
  readonly command: readonly string[];
  readonly blockers: readonly string[];
  readonly attempts: number;
  readonly catalog: {
    readonly ok: boolean;
    readonly requiredToolMarkers: readonly string[];
    readonly missingToolMarkers: readonly string[];
    readonly availableToolNames: readonly string[];
  };
  readonly database: {
    readonly status: 'verified_healthy' | 'verified_unhealthy' | 'schema_mismatch' | 'unverified';
    readonly verified: boolean;
    readonly ok: boolean | null;
    readonly command: readonly string[];
  };
  readonly status: 'sano' | 'incompleto' | 'no cargado' | 'caído' | 'sin tools requeridas';
  readonly diagnostics: {
    readonly stderr: string | null;
    readonly lifecycle: 'closed' | 'timed_out' | 'startup_failed' | 'completed';
  };
}

export interface CommandResult {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
}

export interface McpSddCatalogAndDatabaseEvaluationInput {
  readonly requiredToolMarkers: readonly string[];
  readonly availableToolNames: readonly string[];
  readonly database: {
    readonly exitCode: number | null;
    readonly timedOut?: boolean;
    readonly command: readonly string[];
    readonly stderr?: string | null;
  };
}

export interface McpSddCatalogAndDatabaseEvaluation {
  readonly ok: boolean;
  readonly blockers: readonly ('runtime_contract_mismatch' | 'runtime_db_unhealthy' | 'runtime_schema_mismatch' | 'runtime_db_unverified')[];
  readonly message: string;
  readonly status: 'sano' | 'incompleto' | 'sin tools requeridas';
  readonly catalog: {
    readonly ok: boolean;
    readonly requiredToolMarkers: readonly string[];
    readonly missingToolMarkers: readonly string[];
    readonly availableToolNames: readonly string[];
  };
  readonly database: {
    readonly status: 'verified_healthy' | 'verified_unhealthy' | 'schema_mismatch' | 'unverified';
    readonly verified: boolean;
    readonly ok: boolean | null;
    readonly command: readonly string[];
    readonly diagnostics: {
      readonly stderr: string | null;
    };
  };
}

export type CommandRunner = (
  command: string,
  args: readonly string[],
  options: { readonly cwd?: string; readonly timeoutMs: number; readonly env?: NodeJS.ProcessEnv },
) => Promise<CommandResult>;

const MCP_PROTOCOL_VERSION = '2024-11-05';

export interface SettingsReader {
  get<T>(section: string, defaultValue: T): T;
}

const REQUIRED_TOOL_MARKERS = [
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
];
const DATABASE_HEALTH_PROBE_CODE = [
  'import sys',
  'from alembic.config import Config',
  'from alembic.script import ScriptDirectory',
  'from sqlalchemy import text',
  'from sqlalchemy.exc import SQLAlchemyError',
  'from mcp_sdd.db.health import check_database_connection',
  'from mcp_sdd.db.session import create_engine_from_settings',
  'engine = create_engine_from_settings()',
  'try:',
  '    health = check_database_connection(engine=engine)',
  '    if not health.ok: sys.exit(3)',
  '    heads = set(ScriptDirectory.from_config(Config("alembic.ini")).get_heads())',
  '    try:',
  '        with engine.connect() as connection:',
  '            current = set(connection.execute(text("SELECT version_num FROM alembic_version")).scalars())',
  '    except SQLAlchemyError as error:',
  '        sys.exit(4 if getattr(getattr(error, "orig", None), "sqlstate", None) == "42P01" else 3)',
  '    sys.exit(0 if current == heads else 4)',
  'finally:',
  '    engine.dispose()',
].join('\n');

export function evaluateMcpSddCatalogAndDatabase(
  input: McpSddCatalogAndDatabaseEvaluationInput,
): McpSddCatalogAndDatabaseEvaluation {
  const requiredToolMarkers = [...input.requiredToolMarkers];
  const availableToolNames = [...input.availableToolNames];
  const availableTools = new Set(availableToolNames);
  const missingToolMarkers = requiredToolMarkers.filter((marker) => {
    const shortName = marker.includes(':') ? marker.slice(marker.indexOf(':') + 1) : marker;
    return !availableTools.has(marker) && !availableTools.has(shortName);
  });
  const catalogOk = missingToolMarkers.length === 0;
  const databaseStatus = input.database.timedOut
    ? 'unverified'
    : input.database.exitCode === 0
      ? 'verified_healthy'
      : input.database.exitCode === 3
        ? 'verified_unhealthy'
        : input.database.exitCode === 4
          ? 'schema_mismatch'
        : 'unverified';
  const database = {
    status: databaseStatus,
    verified: databaseStatus !== 'unverified',
    ok: databaseStatus === 'verified_healthy'
      ? true
      : databaseStatus === 'verified_unhealthy' || databaseStatus === 'schema_mismatch'
        ? false
        : null,
    command: sanitizeCommandMetadata(input.database.command),
    diagnostics: { stderr: sanitizeDiagnostic(input.database.stderr ?? '') },
  } as const;

  if (!catalogOk) {
    return {
      ok: false,
      blockers: ['runtime_contract_mismatch'],
      message: 'MCP-SDD runtime responded but required project tools are missing.',
      status: 'sin tools requeridas',
      catalog: { ok: false, requiredToolMarkers, missingToolMarkers, availableToolNames },
      database,
    };
  }
  if (databaseStatus === 'verified_unhealthy') {
    return {
      ok: false,
      blockers: ['runtime_db_unhealthy'],
      message: 'MCP-SDD runtime catalog is available, but PostgreSQL health verification failed.',
      status: 'incompleto',
      catalog: { ok: true, requiredToolMarkers, missingToolMarkers, availableToolNames },
      database,
    };
  }
  if (databaseStatus === 'schema_mismatch') {
    return {
      ok: false,
      blockers: ['runtime_schema_mismatch'],
      message: 'MCP-SDD PostgreSQL schema does not match the installed Alembic head.',
      status: 'incompleto',
      catalog: { ok: true, requiredToolMarkers, missingToolMarkers, availableToolNames },
      database,
    };
  }
  if (databaseStatus === 'unverified') {
    return {
      ok: false,
      blockers: ['runtime_db_unverified'],
      message: 'MCP-SDD runtime catalog is available, but PostgreSQL health is not verified.',
      status: 'incompleto',
      catalog: { ok: true, requiredToolMarkers, missingToolMarkers, availableToolNames },
      database,
    };
  }
  return {
    ok: true,
    blockers: [],
    message: 'MCP-SDD runtime catalog and PostgreSQL health are verified.',
    status: 'sano',
    catalog: { ok: true, requiredToolMarkers, missingToolMarkers, availableToolNames },
    database,
  };
}

export function resolveMcpSddRuntimeConfig(source: SettingsReader): McpSddRuntimeConfig {
  const pythonCommand = normalizeText(source.get('mcpSdd.pythonCommand', 'python')) ?? 'python';
  const moduleName = normalizeText(source.get('mcpSdd.module', 'mcp_sdd.server')) ?? 'mcp_sdd.server';
  const additionalArgs = normalizeStringArray(source.get('mcpSdd.additionalArgs', []));
  const repoPath = normalizeText(source.get('mcpSdd.repoPath', '')) ?? undefined;
  const timeout = source.get('mcpSdd.healthTimeoutMs', 15000);
  const healthTimeoutMs = Number.isInteger(timeout) && timeout > 0 ? timeout : 15000;
  const strictHealthGate = source.get('mcpSdd.strictHealthGate', true) === true;
  const rawServers = source.get('mcpSdd.servers', undefined);
  const servers = normalizeServers(rawServers, {
    command: pythonCommand,
    cwd: repoPath,
    timeoutMs: healthTimeoutMs,
    requiredTools: REQUIRED_TOOL_MARKERS,
  });

  return {
    pythonCommand,
    moduleName,
    additionalArgs,
    repoPath,
    healthTimeoutMs,
    strictHealthGate,
    servers,
    declarationSource: Array.isArray(source.get('mcpSdd.servers', undefined))
      && source.get('mcpSdd.servers', []).length > 0 ? 'declarative' : 'legacy_fallback',
    configurationError: validateServerSettings(rawServers),
  };
}

export function validateMcpSddRepoPath(repoPath: string): string[] {
  const normalizedPath = normalizeText(repoPath);
  if (!normalizedPath || !isAbsolute(normalizedPath)) {
    return ['absolute_path_required'];
  }

  return [
    'pyproject.toml',
    'src/mcp_sdd/server.py',
    'src/mcp_sdd/config.py',
  ].filter((entry) => !existsSync(join(normalizedPath, entry)));
}

export function validateMcpSddRuntimeSelection(
  config: McpSddRuntimeConfig,
  repoPath: string,
  pythonCommand: string,
): string[] {
  const errors: string[] = [];
  const expectedRepoPath = normalizeText(repoPath);
  const configuredRepoPath = normalizeText(config.repoPath);
  const expectedPythonCommand = normalizeText(pythonCommand);

  if (!expectedRepoPath || !configuredRepoPath || !pathsEqual(configuredRepoPath, expectedRepoPath)) {
    errors.push('repo_path_overridden');
  }
  if (!expectedPythonCommand || config.pythonCommand !== expectedPythonCommand) {
    errors.push('python_command_overridden');
  }

  const mcpSddServer = config.servers.find((server) => server.id === 'mcp-sdd');
  if (!mcpSddServer) {
    errors.push('mcp_sdd_server_missing');
    return errors;
  }
  if (!expectedRepoPath || !mcpSddServer.cwd || !pathsEqual(mcpSddServer.cwd, expectedRepoPath)) {
    errors.push('mcp_sdd_server_cwd_mismatch');
  }
  if (!expectedPythonCommand || mcpSddServer.command !== expectedPythonCommand) {
    errors.push('mcp_sdd_server_command_mismatch');
  }
  return errors;
}

export function resolveMcpSddWorkspaceFallback(
  config: McpSddRuntimeConfig,
  workspaceFolders: readonly { readonly name: string; readonly uri: { readonly fsPath: string } }[],
): McpSddRuntimeConfig {
  if (config.declarationSource !== 'legacy_fallback'
    || config.repoPath
    || config.servers.some((server) => server.cwd)) {
    return config;
  }

  const matchingFolders = workspaceFolders
    .filter((folder) => folder.name.toLowerCase() === 'mcp_sdd');
  const candidateRoots = matchingFolders.length > 0
    ? matchingFolders.map((folder) => folder.uri.fsPath)
    : workspaceFolders
      .map((folder) => resolve(folder.uri.fsPath, '..', 'mcp_sdd'))
      .filter((repoPath) => existsSync(join(repoPath, 'pyproject.toml')));
  const uniqueRoots = [...new Set(candidateRoots)];
  if (uniqueRoots.length !== 1) return config;

  const repoPath = uniqueRoots[0];
  return {
    ...config,
    repoPath,
    servers: config.servers.map((server) => ({ ...server, cwd: repoPath })),
  };
}

export function diagnoseMcpAgentAccess(
  agent: string,
  workspace: string,
  requiredTools: readonly string[],
  availableTools: ReadonlySet<string>,
  allowedWorkspaces: readonly string[] = [],
): McpAgentAccessDiagnostic {
  const missing = requiredTools.filter((tool) => {
    const shortName = tool.includes(':') ? tool.slice(tool.indexOf(':') + 1) : tool;
    return !availableTools.has(tool) && !availableTools.has(shortName);
  });
  const normalizedWorkspace = normalizeText(workspace) ?? 'unknown';
  const workspaceBlocked = !isAbsolute(normalizedWorkspace)
    || !existsSync(normalizedWorkspace);
  const blockers = [
    ...(missing.length > 0 ? [`missing_tools:${missing.join(',')}`] : []),
    ...(workspaceBlocked ? ['workspace_inaccessible'] : []),
  ];
  return {
    agent: normalizeText(agent) ?? 'unknown',
    workspace: normalizedWorkspace,
    required_tools: [...requiredTools],
    access: blockers.length === 0,
    blocked_reason: blockers.length === 0 ? null : blockers.join(';'),
  };
}

export async function probeMcpSddRuntime(
  config: McpSddRuntimeConfig,
  runner: CommandRunner = runCommand,
): Promise<McpSddRuntimeProbeResult> {
  const command = config.pythonCommand;
  const args = ['-m', config.moduleName, ...config.additionalArgs];
  const checkedAt = new Date().toISOString();
  const env = runtimeEnvironment(config.repoPath);
  const environmentError = runner === runCommand ? validateRuntimeEnvironment(config) : null;
  if (environmentError) {
    return {
      ok: false,
      checked_at: checkedAt,
      message: environmentError,
      status: 'no cargado',
      command: [command, ...args],
      blockers: ['runtime_environment_invalid'],
      attempts: 1,
      catalog: { ok: false, requiredToolMarkers: REQUIRED_TOOL_MARKERS, missingToolMarkers: REQUIRED_TOOL_MARKERS, availableToolNames: [] },
      database: { status: 'unverified', verified: false, ok: null, command: [command, '-c', DATABASE_HEALTH_PROBE_CODE] },
      diagnostics: { stderr: null, lifecycle: 'startup_failed' },
    };
  }
  let result = runner === runCommand
    ? await runJsonRpcToolsList(command, args, { cwd: config.repoPath, timeoutMs: config.healthTimeoutMs, env })
    : await runner(command, [...args, '--list-tools'], { cwd: config.repoPath, timeoutMs: config.healthTimeoutMs, env });
  let attempts = 1;
  if (runner === runCommand && (result.timedOut || result.exitCode !== 0)) {
    attempts = 2;
    result = await runJsonRpcToolsList(command, args, { cwd: config.repoPath, timeoutMs: config.healthTimeoutMs, env });
  }

  if (result.timedOut) {
    return {
      ok: false,
      checked_at: checkedAt,
      message: 'MCP-SDD runtime health probe timed out before reporting tools.',
        status: 'caído',
      command: [command, ...args],
      blockers: ['runtime_timeout'],
      attempts,
      catalog: {
        ok: false,
        requiredToolMarkers: REQUIRED_TOOL_MARKERS,
        missingToolMarkers: REQUIRED_TOOL_MARKERS,
        availableToolNames: [],
      },
      database: {
        status: 'unverified',
        verified: false,
        ok: null,
        command: [command, '-c', DATABASE_HEALTH_PROBE_CODE],
      },
      diagnostics: { stderr: sanitizeDiagnostic(result.stderr), lifecycle: 'timed_out' },
    };
  }
  if (result.exitCode !== 0) {
    return {
      ok: false,
      checked_at: checkedAt,
      message: 'MCP-SDD runtime health probe failed to start over stdio.',
        status: 'no cargado',
      command: [command, ...args],
      blockers: ['runtime_unavailable'],
      attempts,
      catalog: {
        ok: false,
        requiredToolMarkers: REQUIRED_TOOL_MARKERS,
        missingToolMarkers: REQUIRED_TOOL_MARKERS,
        availableToolNames: [],
      },
      database: {
        status: 'unverified',
        verified: false,
        ok: null,
        command: [command, '-c', DATABASE_HEALTH_PROBE_CODE],
      },
      diagnostics: { stderr: sanitizeDiagnostic(result.stderr), lifecycle: 'startup_failed' },
    };
  }

  const listedTools = parseListedTools(result.stdout);
  const declaredServer = config.servers?.[0];
  const requiredTools = declaredServer?.requiredTools.length
    ? declaredServer.requiredTools
    : REQUIRED_TOOL_MARKERS;
  const missing = requiredTools.filter((marker) => {
    const toolName = marker.includes(':') ? marker.slice(marker.indexOf(':') + 1) : marker;
    return !listedTools.has(marker) && !listedTools.has(toolName);
  });
  if (missing.length > 0) {
    return {
      ok: false,
      checked_at: checkedAt,
      message: 'MCP-SDD runtime responded but required project tools are missing.',
        status: 'sin tools requeridas',
      command: [command, ...args],
      blockers: ['runtime_contract_mismatch'],
      attempts,
      catalog: {
        ok: false,
        requiredToolMarkers: requiredTools,
        missingToolMarkers: missing,
        availableToolNames: [...listedTools],
      },
      database: {
        status: 'unverified',
        verified: false,
        ok: null,
        command: [command, '-c', DATABASE_HEALTH_PROBE_CODE],
      },
      diagnostics: { stderr: sanitizeDiagnostic(result.stderr), lifecycle: 'completed' },
    };
  }

  const databaseCommand = [command, '-c', DATABASE_HEALTH_PROBE_CODE] as const;
  const databaseProbe = await runner(command, ['-c', DATABASE_HEALTH_PROBE_CODE], {
    cwd: config.repoPath,
    timeoutMs: config.healthTimeoutMs,
    env,
  });
  const evaluation = evaluateMcpSddCatalogAndDatabase({
    requiredToolMarkers: requiredTools,
    availableToolNames: [...listedTools],
    database: {
      exitCode: databaseProbe.exitCode,
      timedOut: databaseProbe.timedOut,
      command: databaseCommand,
      stderr: databaseProbe.stderr,
    },
  });
  return {
    ok: evaluation.ok,
    checked_at: checkedAt,
    message: evaluation.message,
    status: evaluation.status,
    command: [command, ...args],
    blockers: evaluation.blockers,
    attempts,
    catalog: evaluation.catalog,
    database: evaluation.database,
    diagnostics: { stderr: evaluation.database.diagnostics.stderr, lifecycle: 'completed' },
  };
}

async function runJsonRpcToolsList(
  command: string,
  args: readonly string[],
  options: { readonly cwd?: string; readonly timeoutMs: number; readonly env?: NodeJS.ProcessEnv },
): Promise<CommandResult> {
  const messages = [
    JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: 'plugin_sdd_v02', version: '0.0.6' },
      },
    }),
    JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} }),
    JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
  ];
  return await new Promise<CommandResult>((resolve) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const settle = (value: CommandResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => {
      child.kill();
      settle({ exitCode: null, stdout, stderr, timedOut: true });
    }, options.timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
      for (const line of stdout.split(/\r?\n/u).slice(0, -1)) {
        try {
                const message = JSON.parse(line) as Record<string, unknown>;
                if (message.id === 1) {
                  child.stdin.write(`${messages[1]}\n${messages[2]}\n`);
                }
                if (message.id === 2) {
            child.kill();
            settle({ exitCode: 0, stdout: JSON.stringify(message), stderr, timedOut: false });
            return;
          }
        } catch {
          // Ignore protocol messages until a complete JSON line is available.
        }
      }
      stdout = stdout.split(/\r?\n/u).at(-1) ?? '';
    });
    child.stderr.on('data', (chunk: string) => { stderr += chunk; });
    child.on('error', () => settle({ exitCode: null, stdout, stderr, timedOut: false }));
    child.on('close', (code) => {
      if (!settled) settle({ exitCode: code, stdout, stderr, timedOut: false });
    });
    child.stdin.write(`${messages[0]}\n`);
  });
}

export async function probeDeclaredMcpServers(
  config: McpSddRuntimeConfig,
  runner: CommandRunner = runCommand,
): Promise<readonly McpDeclaredServerProbe[]> {
  const servers = config.servers ?? [];
  if (servers.length === 0) {
    return [{
      id: 'mcp-sdd',
      mandatory: true,
      result: await probeMcpSddRuntime(config, runner),
    }];
  }
  return await Promise.all(servers.map(async (server) => ({
    id: server.id,
    mandatory: server.mandatory,
    result: await probeMcpSddRuntime({
      ...config,
      pythonCommand: server.command,
      repoPath: server.cwd,
      healthTimeoutMs: server.timeoutMs,
      servers: [server],
    }, runner),
  })));
}

export async function runCommand(
  command: string,
  args: readonly string[],
  options: { readonly cwd?: string; readonly timeoutMs: number; readonly env?: NodeJS.ProcessEnv },
  input = '',
): Promise<CommandResult> {
  return await new Promise<CommandResult>((resolve) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;

    const settle = (value: CommandResult) => {
      if (settled) {
        return;
      }
      settled = true;
      resolve(value);
    };

    const timeoutHandle = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, options.timeoutMs);

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    if (input) {
      child.stdin.write(input);
      child.stdin.end();
    }
    child.on('error', () => {
      clearTimeout(timeoutHandle);
      settle({ exitCode: null, stdout, stderr, timedOut });
    });
    child.on('close', (code) => {
      clearTimeout(timeoutHandle);
      settle({ exitCode: code, stdout, stderr, timedOut });
    });
  });
}

function runtimeEnvironment(repoPath?: string): NodeJS.ProcessEnv {
  const env = { ...process.env };
  if (repoPath) {
    const sourcePath = join(repoPath, 'src');
    env.PYTHONPATH = env.PYTHONPATH
      ? [sourcePath, env.PYTHONPATH].join(delimiter)
      : sourcePath;
  }
  return env;
}

function pathsEqual(left: string, right: string): boolean {
  const normalizedLeft = resolve(left);
  const normalizedRight = resolve(right);
  return process.platform === 'win32'
    ? normalizedLeft.toLowerCase() === normalizedRight.toLowerCase()
    : normalizedLeft === normalizedRight;
}

function sanitizeDiagnostic(value: string): string | null {
  const sanitized = value
    .replace(/("?(?:password|token|secret|api[_-]?key|cookie|authorization|dsn)"?\s*:\s*")[^"]*(")/gi, '$1[redacted]$2')
    .replace(/(password|token|secret|api[_-]?key)\s*[:=]\s*[^\s]+/gi, '$1=[redacted]')
    .replace(/(authorization|cookie|set-cookie)\s*[:=]\s*[^\s]+/gi, '$1=[redacted]')
    .replace(/bearer(?:\s+|-)[a-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
    .replace(/(https?|postgres(?:ql)?|mysql):\/\/([^\s/:]+):([^@\s]+)@/gi, '$1://[redacted]@')
    .replace(/(postgres(?:ql)?(?:\+[^:]+)?:\/\/)[^\s]+/gi, '$1[redacted]')
    .replace(/([?&](?:token|password|secret|api[_-]?key|dsn|cookie)=)[^&\s]*/gi, '$1[redacted]')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, 512);
  return sanitized || null;
}

function sanitizeCommandMetadata(command: readonly string[]): readonly string[] {
  return command.map((part, index) => {
    if (index > 0 && command[index - 1] === '-c') return '[redacted]';
    if (/^(--?(token|password|secret|api[-_]?key|dsn)|DATABASE_URL)$/i.test(command[index - 1] ?? '')) {
      return '[redacted]';
    }
    if (/^--?(token|password|secret|api[-_]?key|dsn)=/i.test(part)
      || /[?&](token|password|secret|api[_-]?key)=/i.test(part)
      || /:\/\/[^/\s]+:[^@/\s]+@/u.test(part)) {
      return '[redacted]';
    }
    return part.length > 240 ? `${part.slice(0, 237)}...` : part;
  });
}

function validateRuntimeEnvironment(config: McpSddRuntimeConfig): string | null {
  if (!config.repoPath) return null;
  if (!isAbsolute(config.repoPath)) return 'MCP-SDD runtime cwd must be an absolute path.';
  if (!existsSync(config.repoPath)) return 'MCP-SDD runtime cwd does not exist.';
  try {
    accessSync(config.repoPath, constants.R_OK | constants.X_OK);
  } catch {
    return 'MCP-SDD runtime cwd is not accessible.';
  }
  const projectFile = join(config.repoPath, 'pyproject.toml');
  if (!existsSync(projectFile)) return 'MCP-SDD runtime cwd does not contain pyproject.toml.';
  try {
    accessSync(projectFile, constants.R_OK);
  } catch {
    return 'MCP-SDD runtime pyproject.toml is not readable.';
  }
  return null;
}

function normalizeServers(
    value: unknown,
    fallback: { command: string; cwd?: string; timeoutMs: number; requiredTools: readonly string[] },
  ): readonly McpServerDescriptor[] {
    if (!Array.isArray(value) || value.length === 0) {
      return [{
        id: 'mcp-sdd',
        command: fallback.command,
        cwd: fallback.cwd,
        transport: 'stdio',
        requiredTools: fallback.requiredTools,
        timeoutMs: fallback.timeoutMs,
        mandatory: true,
      }];
    }
    return value.flatMap((item, index) => {
      if (!item || typeof item !== 'object') return [];
      const entry = item as Record<string, unknown>;
      const id = normalizeText(entry.id) ?? `mcp-${index + 1}`;
      const command = normalizeText(entry.command) ?? fallback.command;
      const timeout = entry.timeoutMs;
      return [{
        id,
        command,
        cwd: normalizeText(entry.cwd) ?? fallback.cwd,
        transport: 'stdio' as const,
        requiredTools: normalizeStringArray(entry.requiredTools),
        timeoutMs: Number.isInteger(timeout) && (timeout as number) > 0 ? timeout as number : fallback.timeoutMs,
        mandatory: entry.mandatory !== false,
      }];
    });
  }

function parseListedTools(output: string): Set<string> {
  try {
    const parsed: unknown = JSON.parse(output);
    const names = extractToolNames(parsed);
    if (names.length > 0) {
      return new Set(names);
    }
  } catch {
    // Preserve compatibility with the legacy newline-delimited probe output.
  }
  const tools = output
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  return new Set(tools);
}

function validateServerSettings(value: unknown): string | null {
  if (value === undefined || value === null || (Array.isArray(value) && value.length === 0)) return null;
  if (!Array.isArray(value)) return 'mcpSdd.servers must be an array.';
  for (const [index, item] of value.entries()) {
    if (!item || typeof item !== 'object') return `mcpSdd.servers[${index}] must be an object.`;
    const entry = item as Record<string, unknown>;
    if (!normalizeText(entry.id) || !normalizeText(entry.command)) return `mcpSdd.servers[${index}] requires id and command.`;
    if (entry.transport !== 'stdio') return `mcpSdd.servers[${index}] transport must be stdio.`;
    if (!Array.isArray(entry.requiredTools)) return `mcpSdd.servers[${index}] requiredTools must be an array.`;
    if (!Number.isInteger(entry.timeoutMs) || (entry.timeoutMs as number) <= 0) return `mcpSdd.servers[${index}] timeoutMs must be positive.`;
    if (typeof entry.mandatory !== 'boolean') return `mcpSdd.servers[${index}] mandatory must be boolean.`;
  }
  return null;
}

function extractToolNames(value: unknown): string[] {
  if (!value || typeof value !== 'object') return [];
  const record = value as Record<string, unknown>;
  const result = record.result;
  const source = result && typeof result === 'object'
    ? (result as Record<string, unknown>).tools
    : record.tools;
  if (!Array.isArray(source)) return [];
  return source.flatMap((tool) => {
    if (!tool || typeof tool !== 'object') return [];
    const name = (tool as Record<string, unknown>).name;
    return typeof name === 'string' && name.trim().length > 0 ? [name.trim()] : [];
  });
}

function normalizeStringArray(value: unknown): readonly string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function normalizeText(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}
