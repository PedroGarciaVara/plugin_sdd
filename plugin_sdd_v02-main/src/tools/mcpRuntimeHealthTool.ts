import * as vscode from 'vscode';
import * as path from 'node:path';
import {
  diagnoseMcpAgentAccess,
  probeDeclaredMcpServers,
  resolveMcpSddRuntimeConfig,
  resolveMcpSddWorkspaceFallback,
  validateMcpSddRepoPath,
  type McpSddRuntimeProbeResult,
} from '../mcp/mcpSddRuntimeContract';

export const MCP_RUNTIME_HEALTH_TOOL_NAME = 'sdd_mcp_runtime_health_gate';

export interface McpRuntimeHealthInput {
  readonly project_name?: string;
  readonly local_path?: string;
  readonly change_id?: string;
  readonly cycle_id?: string;
  readonly phase?: string;
  readonly agent?: string;
  readonly actor?: string;
  readonly correlation_id?: string;
  readonly idempotency_key?: string;
  readonly operation?: 'read' | 'write';
}

interface RuntimeEnvelope {
  readonly ok: boolean;
  readonly project_id: string | null;
  readonly change_id: string | null;
  readonly artifacts: readonly never[];
  readonly current_version: null;
  readonly relations: readonly never[];
  readonly error_code: string | null;
  readonly message: string;
  readonly blockers: readonly string[];
  readonly recommended_next_tool: string | null;
  readonly metadata: {
    readonly runtime: {
      readonly project_locator: Record<string, string>;
      readonly runtime_root_source: 'input_local_path' | 'configuration';
      readonly execution_status: 'completed' | 'not_started' | 'unconfirmed';
      readonly cycle_id: string | null;
      readonly phase: string | null;
      readonly agent: string;
      readonly actor: string;
      readonly correlation_id: string;
      readonly idempotency_key: string | null;
      readonly checked_at: string;
      readonly created_at: string;
      readonly updated_at: string;
      readonly server_statuses: readonly {
        readonly id: string;
        readonly mandatory: boolean;
        readonly ok: boolean;
        readonly status: string;
        readonly blockers: readonly string[];
        readonly lifecycle: string;
        readonly stderr: string | null;
        readonly catalog: {
          readonly required_tools: readonly string[];
          readonly missing_tools: readonly string[];
          readonly available_tools: readonly string[];
        };
      }[];
      readonly transport: {
        readonly mode: 'stdio';
        readonly command: readonly string[];
        readonly attempts: number;
        readonly declaration_source: 'declarative' | 'legacy_fallback';
      };
      readonly health: {
        readonly ok: boolean;
        readonly message: string;
        readonly status: 'sano' | 'incompleto' | 'no cargado' | 'caído' | 'sin tools requeridas';
        readonly catalog_ok: boolean;
        readonly catalog: {
          readonly required_tools: readonly string[];
          readonly missing_tools: readonly string[];
          readonly available_tools: readonly string[];
        };
        readonly database_status: 'verified_healthy' | 'verified_unhealthy' | 'schema_mismatch' | 'unverified';
        readonly database_verified: boolean;
        readonly access: {
          readonly agent: string;
          readonly workspace: string;
          readonly required_tools: readonly string[];
          readonly access: boolean;
          readonly blocked_reason: string | null;
        };
        readonly diagnostics: {
          readonly lifecycle: string;
          readonly stderr: string | null;
        };
      };
    };
  };
}

export interface McpRuntimeHealthToolDependencies {
  readonly resolveConfig?: typeof resolveMcpSddRuntimeConfig;
  readonly probeServers?: typeof probeDeclaredMcpServers;
  readonly diagnoseAccess?: typeof diagnoseMcpAgentAccess;
  readonly validateRepoPath?: typeof validateMcpSddRepoPath;
}

export class McpRuntimeHealthTool implements vscode.LanguageModelTool<McpRuntimeHealthInput> {
  public constructor(private readonly dependencies: McpRuntimeHealthToolDependencies = {}) {}

  public async invoke(
    options: vscode.LanguageModelToolInvocationOptions<McpRuntimeHealthInput>,
    token: vscode.CancellationToken,
  ): Promise<vscode.LanguageModelToolResult> {
    if (token.isCancellationRequested) {
      throw new vscode.CancellationError();
    }

    const input = validateInput(options.input);
    if (input.operation === 'write' && !input.idempotency_key) {
      return toToolResult(buildInvalidInputEnvelope(input, 'idempotency_key is required for write operations.'));
    }

    const resolveConfig = this.dependencies.resolveConfig ?? resolveMcpSddRuntimeConfig;
    const probeServers = this.dependencies.probeServers ?? probeDeclaredMcpServers;
    const diagnoseAccess = this.dependencies.diagnoseAccess ?? diagnoseMcpAgentAccess;
    const validateRepoPath = this.dependencies.validateRepoPath ?? validateMcpSddRepoPath;
    let config = resolveMcpSddWorkspaceFallback(
      resolveConfig(vscode.workspace.getConfiguration('pluginSddV02')),
      vscode.workspace.workspaceFolders ?? [],
    );
    if (config.configurationError) {
      return toToolResult(buildBlockedEnvelope(
        input,
        buildEmptyHealthResult(config.configurationError),
        undefined,
        'legacy_fallback',
        [],
        'not_started',
      ));
    }
    const localPath = input.local_path;
    if (localPath) {
      const pathErrors = validateRepoPath(localPath);
      if (pathErrors.length > 0) {
        return toToolResult(buildBlockedEnvelope(
          input,
          buildEmptyHealthResult(`The supplied local_path is not a valid MCP-SDD repository root (${pathErrors.join(', ')}).`, 'mcp_sdd_path_invalid'),
          undefined,
          'legacy_fallback',
          [],
          'not_started',
        ));
      }
      if (!config.servers.some((server) => server.id === 'mcp-sdd')) {
        return toToolResult(buildBlockedEnvelope(
          input,
          buildEmptyHealthResult('The configured MCP-SDD server must use id mcp-sdd to accept local_path.', 'mcp_sdd_server_missing'),
          undefined,
          'legacy_fallback',
          [],
          'not_started',
        ));
      }
      config = {
        ...config,
        repoPath: localPath,
        servers: config.servers.map((server) => server.id === 'mcp-sdd'
          ? { ...server, cwd: localPath }
          : server),
      };
    }
    const serverProbes = await probeServers(config);
    const health = serverProbes.find((probe) => probe.mandatory && !probe.result.ok)?.result
      ?? serverProbes.find((probe) => probe.mandatory)?.result
      ?? serverProbes[0]?.result;
    if (!health) {
      return toToolResult(buildBlockedEnvelope(
        input,
        buildEmptyHealthResult(),
        undefined,
        config.declarationSource,
        [],
        'unconfirmed',
      ));
    }
    const accessProbes = serverProbes.filter((probe) => probe.mandatory && probe.result.ok);
    const accessCatalog = accessProbes.reduce((catalog, probe) => ({
      requiredToolMarkers: [...new Set([...catalog.requiredToolMarkers, ...probe.result.catalog.requiredToolMarkers])],
      availableToolNames: [...new Set([...catalog.availableToolNames, ...probe.result.catalog.availableToolNames])],
    }), { requiredToolMarkers: [] as string[], availableToolNames: [] as string[] });
    const projectFolder = input.project_name
      ? (vscode.workspace.workspaceFolders ?? []).find((folder) => folder.name === input.project_name)?.uri.fsPath
        ?? (path.basename(config.repoPath ?? '') === input.project_name ? config.repoPath : undefined)
      : config.repoPath;
    const access = diagnoseAccess(
      input.agent,
      projectFolder ?? '',
      accessCatalog.requiredToolMarkers,
      new Set(accessCatalog.availableToolNames),
      config.servers.filter((server) => server.mandatory)
        .map((server) => server.cwd)
        .filter((cwd): cwd is string => Boolean(cwd)),
    );
    const serverStatuses = serverProbes.map((probe) => ({
      id: probe.id,
      mandatory: probe.mandatory,
      ok: probe.result.ok,
      status: probe.result.status,
      blockers: probe.result.blockers,
      lifecycle: probe.result.diagnostics.lifecycle,
      stderr: probe.result.diagnostics.stderr,
      catalog: {
        required_tools: probe.result.catalog.requiredToolMarkers,
        missing_tools: probe.result.catalog.missingToolMarkers,
        available_tools: probe.result.catalog.availableToolNames,
      },
    }));
    const mandatoryFailure = serverProbes.some((probe) => probe.mandatory && !probe.result.ok);
    if (mandatoryFailure || !access.access || (!health.ok && (config.strictHealthGate || input.operation === 'write'))) {
      return toToolResult(buildBlockedEnvelope(input, health, access, config.declarationSource, serverStatuses));
    }
    return toToolResult(buildSuccessEnvelope(input, health, access, config.declarationSource, serverStatuses));
  }
}

function buildEmptyHealthResult(
  reason = 'No MCP server is configured for the runtime health gate.',
  blocker = 'runtime_configuration_invalid',
): McpSddRuntimeProbeResult {
  const now = new Date().toISOString();
  return {
    ok: false,
    checked_at: now,
    message: reason,
    status: 'no cargado',
    command: [],
    blockers: [blocker],
    attempts: 1,
    catalog: { ok: false, requiredToolMarkers: [], missingToolMarkers: [], availableToolNames: [] },
    database: { status: 'unverified', verified: false, ok: null, command: [] },
    diagnostics: { stderr: null, lifecycle: 'startup_failed' },
  };
}

function buildSuccessEnvelope(input: RequiredRuntimeInput, health: McpSddRuntimeProbeResult, access: RuntimeEnvelope['metadata']['runtime']['health']['access'], declarationSource: 'declarative' | 'legacy_fallback', serverStatuses: RuntimeEnvelope['metadata']['runtime']['server_statuses']): RuntimeEnvelope {
  const now = new Date().toISOString();
  return {
    ok: true,
    project_id: null,
    change_id: input.change_id,
    artifacts: [],
    current_version: null,
    relations: [],
    error_code: null,
    message: 'Runtime health gate passed; governed operations can continue.',
    blockers: [],
    recommended_next_tool: null,
    metadata: buildRuntimeMetadata(input, health, now, access, declarationSource, serverStatuses),
  };
}

function buildBlockedEnvelope(input: RequiredRuntimeInput, health: McpSddRuntimeProbeResult, access?: RuntimeEnvelope['metadata']['runtime']['health']['access'], declarationSource: 'declarative' | 'legacy_fallback' = 'legacy_fallback', serverStatuses: RuntimeEnvelope['metadata']['runtime']['server_statuses'] = [], executionStatus: RuntimeEnvelope['metadata']['runtime']['execution_status'] = 'completed'): RuntimeEnvelope {
  const now = new Date().toISOString();
  return {
    ok: false,
    project_id: null,
    change_id: input.change_id,
    artifacts: [],
    current_version: null,
    relations: [],
    error_code: 'RUNTIME_HEALTH_FAILED',
    message: 'Runtime health gate blocked governed operations before any write.',
    blockers: health.blockers,
    recommended_next_tool: 'resolve_project',
    metadata: buildRuntimeMetadata(input, health, now, access, declarationSource, serverStatuses, executionStatus),
  };
}

function buildInvalidInputEnvelope(input: RequiredRuntimeInput, message: string): RuntimeEnvelope {
  const now = new Date().toISOString();
  const probe: McpSddRuntimeProbeResult = {
    ok: false,
    checked_at: now,
    message,
    status: 'incompleto',
    command: [],
    blockers: ['idempotency_key'],
    attempts: 1,
    catalog: {
      ok: false,
      requiredToolMarkers: [],
      missingToolMarkers: [],
      availableToolNames: [],
    },
    database: {
      status: 'unverified',
      verified: false,
      ok: null,
      command: [],
    },
    diagnostics: { stderr: null, lifecycle: 'completed' },
  };
  return {
    ok: false,
    project_id: null,
    change_id: input.change_id,
    artifacts: [],
    current_version: null,
    relations: [],
    error_code: 'INVALID_TOOL_INPUT',
    message,
    blockers: ['idempotency_key'],
    recommended_next_tool: 'resolve_project',
    metadata: buildRuntimeMetadata(input, probe, now, undefined, 'legacy_fallback', [], 'not_started'),
  };
}

function buildRuntimeMetadata(
  input: RequiredRuntimeInput,
  health: McpSddRuntimeProbeResult,
  now: string,
  access?: RuntimeEnvelope['metadata']['runtime']['health']['access'],
  declarationSource: 'declarative' | 'legacy_fallback' = 'legacy_fallback',
  serverStatuses: RuntimeEnvelope['metadata']['runtime']['server_statuses'] = [],
  executionStatus: RuntimeEnvelope['metadata']['runtime']['execution_status'] = 'completed',
): RuntimeEnvelope['metadata'] {
  return {
    runtime: {
      project_locator: {
        ...(input.project_name ? { project_name: input.project_name } : {}),
      },
      runtime_root_source: input.local_path ? 'input_local_path' : 'configuration',
      execution_status: executionStatus,
      cycle_id: input.cycle_id,
      phase: input.phase,
      agent: input.agent,
      actor: input.actor,
      correlation_id: input.correlation_id,
      idempotency_key: input.idempotency_key ? '[present]' : null,
      checked_at: health.checked_at,
      created_at: now,
      updated_at: now,
      server_statuses: serverStatuses,
      transport: {
        mode: 'stdio',
        command: sanitizeCommand(health.command),
        attempts: health.attempts,
        declaration_source: declarationSource,
      },
      health: {
        ok: health.ok,
        message: health.message,
        status: health.status,
        catalog_ok: health.catalog.ok,
          catalog: {
            required_tools: health.catalog.requiredToolMarkers,
            missing_tools: health.catalog.missingToolMarkers,
            available_tools: health.catalog.availableToolNames,
          },
        database_status: health.database.status,
        database_verified: health.database.verified,
        access: access ?? {
          agent: input.agent,
          workspace: input.project_name ?? 'unknown',
          required_tools: health.catalog.requiredToolMarkers,
          access: false,
          blocked_reason: 'access_not_evaluated',
        },
        diagnostics: {
          lifecycle: health.diagnostics.lifecycle,
          stderr: health.diagnostics.stderr,
        },
      },
    },
  };
}

function sanitizeCommand(command: readonly string[]): readonly string[] {
  return command.map((part, index) => {
    if (index > 0 && command[index - 1] === '-c') return '[redacted]';
    if (/^(--?(token|password|secret|api[-_]?key|dsn)|DATABASE_URL)$/i.test(command[index - 1] ?? '')) return '[redacted]';
    if (/^--?(token|password|secret|api[-_]?key|dsn)=/i.test(part)
      || /[?&](token|password|secret|api[-_]?key)=/i.test(part)
      || /:\/\/[^/\s]+:[^@/\s]+@/u.test(part)) return '[redacted]';
    return part.length > 240 ? `${part.slice(0, 237)}...` : part;
  });
}

function sanitizeLocator(value: string): string {
  return value
    .replace(/:\/\/([^/:\s]+):([^@\s]+)@/u, '://[redacted]@')
    .replace(/([?&](?:token|password|secret|api[-_]?key)=)[^&\s]*/giu, '$1[redacted]');
}

function toToolResult(payload: RuntimeEnvelope): vscode.LanguageModelToolResult {
  return new vscode.LanguageModelToolResult([
    new vscode.LanguageModelTextPart(JSON.stringify(payload)),
  ]);
}

type RequiredRuntimeInput = {
  readonly project_name: string | null;
  readonly local_path: string | null;
  readonly change_id: string | null;
  readonly cycle_id: string | null;
  readonly phase: string | null;
  readonly agent: string;
  readonly actor: string;
  readonly correlation_id: string;
  readonly idempotency_key: string | null;
  readonly operation: 'read' | 'write';
};

function validateInput(input: unknown): RequiredRuntimeInput {
  const record = isRecord(input) ? input : {};
  if (['project_id', 'gitlab_repository_url'].some((field) => optionalText(record[field]))) {
    throw new Error('Use project_name to identify a project; local_path only selects the MCP-SDD runtime root.');
  }
  const localPath = optionalText(record.local_path);
  if (record.local_path !== undefined && !localPath) {
    throw new Error('local_path must be a non-empty string when provided.');
  }
  const locator = {
    project_name: optionalText(record.project_name),
    local_path: localPath,
  };
  if (!locator.project_name) {
    throw new Error('project_name is required to identify a project.');
  }
  const operation = record.operation === 'write' ? 'write' : 'read';
  return {
    ...locator,
    change_id: optionalText(record.change_id),
    cycle_id: optionalText(record.cycle_id),
    phase: optionalText(record.phase),
    agent: optionalText(record.agent) ?? 'agent_plugin_sdd',
    actor: optionalText(record.actor) ?? 'plugin_sdd_v02',
    correlation_id: optionalText(record.correlation_id) ?? `corr-${Date.now()}`,
    idempotency_key: optionalText(record.idempotency_key),
    operation,
  };
}

function optionalText(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
