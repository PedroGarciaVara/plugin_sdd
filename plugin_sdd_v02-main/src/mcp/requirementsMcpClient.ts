import { delimiter, join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import {
  logRequirementsEvent,
  type RequirementsLogSink,
} from '../ui/requirementsTelemetry';
import {
  diagnoseMcpAgentAccess,
  probeDeclaredMcpServers,
  resolveMcpSddRuntimeConfig,
  type McpSddRuntimeConfig,
} from './mcpSddRuntimeContract';

export const REQUIREMENTS_CYCLE_ID = 'CYCLE-REQ05-01';
export const REQUIREMENTS_PHASE = 'requirements';
export const REQUIREMENTS_AGENT = 'plugin_sdd_v02';

export interface ProjectLocator {
  readonly project_name: string;
  readonly change_id?: string;
}

export interface ChangeRow {
  readonly change_id: string;
  readonly change_key: string;
  readonly title: string;
  readonly status: string;
  readonly current_version: number;
}

export interface RequirementRow {
  readonly requirement_id: string;
  readonly requirement_key: string;
  readonly title: string;
  readonly status: string | null;
  readonly version: number;
  readonly cycle_id: string | null;
  readonly phase: string | null;
  readonly agent: string | null;
  readonly created_at: string | null;
  readonly updated_at: string | null;
  readonly description: string;
  readonly text_markdown?: string | null;
  readonly text_markdown_sha256?: string | null;
  readonly text_markdown_byte_length?: number | null;
}

export const REQUIREMENT_COLUMNS = [
  'requirement_key', 'title', 'version',
] as const;

export const SPECIFICATION_COLUMNS = ['spec_key', 'title', 'status', 'current_version'] as const;
export const TASK_PLAN_COLUMNS = ['plan_key', 'title', 'status', 'current_version'] as const;
export const TASK_COLUMNS = ['task_key', 'title', 'status', 'current_version'] as const;

export interface RequirementsTrace {
  readonly project_locator: ProjectLocator;
  readonly project_id: string;
  readonly change_id: string | null;
  readonly cycle_id: string;
  readonly phase: string;
  readonly agent: string;
  readonly correlation_id: string;
}

export interface SpecificationRow {
  readonly specification_id: string;
  readonly requirement_id: string | null;
  readonly spec_key: string;
  readonly title: string;
  readonly status: string;
  readonly current_version: number;
  readonly description: string;
  readonly text_markdown?: string | null;
  readonly text_markdown_sha256?: string | null;
  readonly text_markdown_byte_length?: number | null;
  readonly requirement_ids: readonly string[];
  readonly metadata_json: Readonly<Record<string, unknown>>;
  readonly approved_at: string | null;
}

export interface TaskPlanRow {
  readonly task_plan_id: string;
  readonly specification_id: string;
  readonly plan_key: string;
  readonly title: string;
  readonly objective: string;
  readonly status: string;
  readonly current_version: number;
  readonly text_markdown?: string | null;
  readonly text_markdown_sha256?: string | null;
  readonly text_markdown_byte_length?: number | null;
  readonly metadata_json: Readonly<Record<string, unknown>>;
  readonly created_at: string | null;
  readonly updated_at: string | null;
}

export interface TaskRow {
  readonly task_id: string;
  readonly task_plan_id: string;
  readonly specification_id: string;
  readonly task_key: string;
  readonly title: string;
  readonly objective: string;
  readonly status: string;
  readonly current_version: number;
  readonly input_artifacts: readonly Record<string, unknown>[];
  readonly expected_outputs: readonly Record<string, unknown>[];
  readonly acceptance_checks: readonly string[];
  readonly traceability: readonly Record<string, unknown>[];
  readonly in_scope: readonly string[];
  readonly out_of_scope: readonly string[];
  readonly required_skills: readonly string[];
  readonly implementation_notes: string | null;
  readonly rejection_reason?: string | null;
  readonly failure_handling: readonly Record<string, unknown>[];
  readonly code_examples: readonly Record<string, unknown>[];
  readonly created_at: string | null;
  readonly updated_at: string | null;
}

export interface RequirementsResult {
  readonly state: 'ready' | 'empty' | 'error';
  readonly rows: readonly RequirementRow[];
  readonly trace: RequirementsTrace;
  readonly message?: string;
}

export interface SpecificationsResult {
  readonly state: 'ready' | 'empty' | 'error';
  readonly rows: readonly SpecificationRow[];
  readonly diagnostics?: readonly string[];
  readonly message?: string;
}

export interface TaskPlansResult {
  readonly state: 'ready' | 'empty' | 'error';
  readonly rows: readonly TaskPlanRow[];
  readonly diagnostics?: readonly string[];
  readonly message?: string;
}

export interface TasksResult {
  readonly state: 'ready' | 'empty' | 'error';
  readonly rows: readonly TaskRow[];
  readonly diagnostics?: readonly string[];
  readonly message?: string;
}

export type ToolCaller = ((tool: string, input: Record<string, unknown>) => Promise<unknown>) & {
  dispose?: () => Promise<void>;
};
export type RuntimePreflight = (locator?: ProjectLocator) => Promise<ReadonlySet<string> | void>;

class SafeReadError extends Error {}

export class ProjectNotRegisteredError extends Error {
  constructor() { super('Este proyecto todavía no está registrado en MCP-SDD.'); }
}

export class RequirementsMcpClient {
  private readonly resolvedProjects = new Map<string, { project_id: string; change_id: string | null }>();
  private availableTools: ReadonlySet<string> | undefined;

  public constructor(
    private readonly caller: ToolCaller,
    private readonly correlationFactory: () => string = () => `req-${Date.now()}`,
    private readonly runtimePreflight?: RuntimePreflight,
    private readonly output?: RequirementsLogSink,
  ) {}

  public createCorrelationId(): string {
    return this.correlationFactory();
  }

  public async dispose(): Promise<void> { await this.caller.dispose?.(); }

  private async ensureRuntimeReady(locator?: ProjectLocator): Promise<void> {
    this.availableTools = (await this.runtimePreflight?.(locator)) ?? undefined;
  }

  private async callTool(tool: string, input: Record<string, unknown>): Promise<unknown> {
    if (this.availableTools && !this.availableTools.has(tool)) {
      throw new Error(`MCP-SDD no anuncia la tool de lectura «${tool}».`);
    }
    const correlation_id = typeof input.correlation_id === 'string' ? input.correlation_id : undefined;
    const family = toolFamily(tool);
    const startedAt = Date.now();
    logRequirementsEvent(this.output, 'mcp_tool.start', {
      tool_name: tool, family, correlation_id, operation: tool,
    });
    try {
      const result = await this.caller(tool, input);
      const record = isRecord(result) ? result : {};
      const failed = record.ok === false || record.isError === true;
      logRequirementsEvent(this.output, 'mcp_tool.end', {
        tool_name: tool, family, correlation_id, operation: tool,
        status: failed ? 'error' : 'success', elapsed_ms: Date.now() - startedAt,
        count: safeResultCount(tool, record),
        ...(failed ? { error_code: safeErrorCode(record.error_code) } : {}),
      });
      return result;
    } catch (error: unknown) {
      logRequirementsEvent(this.output, 'mcp_tool.error', {
        tool_name: tool, family, correlation_id, operation: tool,
        status: 'error', elapsed_ms: Date.now() - startedAt, error_code: 'tool_call_failed',
      });
      throw new SafeReadError(safeErrorMessage(error));
    }
  }

  private async safeRead<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error: unknown) {
      if (error instanceof ProjectNotRegisteredError) throw error;
      throw new SafeReadError(safeErrorMessage(error));
    }
  }

  private traceContext(correlation_id?: string): Record<string, string> {
    return {
      cycle_id: REQUIREMENTS_CYCLE_ID,
      phase: REQUIREMENTS_PHASE,
      agent: REQUIREMENTS_AGENT,
      correlation_id: correlation_id ?? this.correlationFactory(),
    };
  }

  public async resolveProject(
    locator: ProjectLocator,
    correlation_id?: string,
  ): Promise<{ project_id: string; change_id: string | null }> {
    return this.safeRead(async () => {
    await this.ensureRuntimeReady(locator);
    const cacheKey = JSON.stringify({ ...sanitizeLocator(locator), change_id: locator.change_id ?? null });
    const cached = this.resolvedProjects.get(cacheKey);
    if (cached) return { ...cached, change_id: locator.change_id ?? cached.change_id };
    const projectLocator = sanitizeLocator(locator);
    let resolved: Record<string, any> | undefined;
    let lastError: unknown;
    try {
      resolved = unwrap(await this.callTool('resolve_project', {
        ...projectLocator,
        ...this.traceContext(correlation_id),
      }));
    } catch (error: unknown) {
      lastError = error;
    }
    if (!resolved) throw lastError ?? new Error('El proyecto no se pudo resolver.');
    const project_id = text(resolved.project_id);
    if (!project_id) throw new Error('El proyecto no se pudo resolver de forma determinista.');
    const result = { project_id, change_id: text(resolved.change_id) };
    this.resolvedProjects.set(cacheKey, result);
    return { ...result, change_id: locator.change_id ?? result.change_id };
    });
  }

  public async listChanges(locator: ProjectLocator, correlation_id?: string): Promise<ChangeRow[]> {
    return this.safeRead(async () => {
    await this.ensureRuntimeReady(locator);
    await this.resolveProject(locator, correlation_id);
    const response = unwrap(await this.callTool('list_changes', {
      ...sanitizeLocator(locator),
      ...this.traceContext(correlation_id),
    }));
    const raw = response.metadata?.changes;
    if (!Array.isArray(raw)) throw new Error('MCP-SDD no devolvió el catálogo de cambios.');
    const seen = new Set<string>();
    return raw.map((item: unknown) => {
      if (!isRecord(item) || !text(item.change_id) || !text(item.change_key)
        || !text(item.title) || !text(item.status) || !Number.isInteger(item.current_version)) {
        throw new Error('MCP-SDD devolvió un cambio inválido.');
      }
      if (seen.has(item.change_id)) throw new Error('MCP-SDD devolvió cambios duplicados.');
      seen.add(item.change_id);
      return {
        change_id: item.change_id,
        change_key: item.change_key,
        title: item.title,
        status: item.status,
        current_version: item.current_version,
      };
    });
    });
  }

  public async listRequirements(locator: ProjectLocator, flowCorrelationId?: string): Promise<RequirementsResult> {
    const correlation_id = flowCorrelationId ?? this.createCorrelationId();
    const traceBase = {
      project_locator: sanitizeLocator(locator),
      change_id: null,
      cycle_id: REQUIREMENTS_CYCLE_ID,
      phase: REQUIREMENTS_PHASE,
      agent: REQUIREMENTS_AGENT,
      correlation_id,
    };
    try {
      await this.ensureRuntimeReady(locator);
      const resolved = await this.resolveProject(locator, correlation_id);
      const project_id = resolved.project_id;
      const change_id = resolved.change_id;
      const payload = {
        ...sanitizeLocator(locator),
        ...(change_id ? { change_id } : {}),
        correlation_id,
      };
      const listed = unwrap(await this.callTool('list_requirements', payload));
      const rows = normalizeRows(listed);
      const trace: RequirementsTrace = { ...traceBase, project_id, change_id };
      return { state: rows.length ? 'ready' : 'empty', rows, trace,
        ...(rows.length ? {} : { message: 'No hay requerimientos para este proyecto' }) };
    } catch (error: unknown) {
      const message = safeErrorMessage(error);
      return {
        state: 'error', rows: [],
        trace: { ...traceBase, project_id: '' },
        message,
      };
    }
  }

  public async listSpecifications(
    locator: ProjectLocator,
    requirement_id: string,
    flowCorrelationId?: string,
  ): Promise<SpecificationsResult> {
    const correlation_id = flowCorrelationId ?? this.createCorrelationId();
    try {
      await this.ensureRuntimeReady(locator);
      const resolved = await this.resolveProject(locator, correlation_id);
      const listed = unwrap(await this.callTool('list_specifications', {
        ...sanitizeLocator(locator),
        ...(resolved.change_id ? { change_id: resolved.change_id } : {}),
        requirement_id,
        correlation_id,
      }));
      const normalized = normalizeSpecificationsForRequirement(listed, requirement_id);
      const rows = normalized.rows;
      return { state: rows.length ? 'ready' : 'empty', rows,
        ...(normalized.diagnostics.length ? { diagnostics: normalized.diagnostics } : {}),
        ...(rows.length ? {} : { message: 'No hay spec para este requerimiento' }) };
    } catch (error: unknown) {
      return { state: 'error', rows: [], message: safeErrorMessage(error) };
    }
  }

  public async getSpecification(
    locator: ProjectLocator,
    specification_id: string,
    flowCorrelationId?: string,
  ): Promise<SpecificationRow> {
    return this.safeRead(async () => {
    const correlation_id = flowCorrelationId ?? this.createCorrelationId();
    await this.ensureRuntimeReady(locator);
    const resolved = await this.resolveProject(locator, correlation_id);
    const response = unwrap(await this.callTool('get_specification', {
      ...sanitizeLocator(locator),
      ...(resolved.change_id ? { change_id: resolved.change_id } : {}), specification_id,
      ...this.traceContext(correlation_id),
      include_content: true,
    }));
    const artifact = normalizeSpecification(response.metadata ?? response);
    if (artifact.specification_id !== specification_id) throw new Error('MCP-SDD devolvió un artefacto distinto del solicitado.');
    return artifact;
    });
  }

  public async getRequirement(
    locator: ProjectLocator,
    requirement_id: string,
    flowCorrelationId?: string,
  ): Promise<RequirementRow> {
    return this.safeRead(async () => {
    const correlation_id = flowCorrelationId ?? this.createCorrelationId();
    await this.ensureRuntimeReady(locator);
    const resolved = await this.resolveProject(locator, correlation_id);
    const response = unwrap(await this.callTool('get_requirement', {
      ...sanitizeLocator(locator),
      ...(resolved.change_id ? { change_id: resolved.change_id } : {}),
      requirement_id, include_content: true, ...this.traceContext(correlation_id),
    }));
    const artifact = normalizeRequirement(response.metadata ?? response);
    if (artifact.requirement_id !== requirement_id) throw new Error('MCP-SDD devolvió un artefacto distinto del solicitado.');
    return artifact;
    });
  }

  public async listTaskPlans(
    locator: ProjectLocator,
    specification_id: string,
    flowCorrelationId?: string,
  ): Promise<TaskPlansResult> {
    const correlation_id = flowCorrelationId ?? this.createCorrelationId();
    try {
      await this.ensureRuntimeReady(locator);
      const resolved = await this.resolveProject(locator, correlation_id);
      const listed = unwrap(await this.callTool('list_task_plans', {
        ...sanitizeLocator(locator),
        ...(resolved.change_id ? { change_id: resolved.change_id } : {}),
        specification_id,
        correlation_id,
      }));
      const normalized = normalizeTaskPlansForSpecification(listed, specification_id);
      const rows = normalized.rows;
      return { state: rows.length ? 'ready' : 'empty', rows,
        ...(normalized.diagnostics.length ? { diagnostics: normalized.diagnostics } : {}),
        ...(rows.length ? {} : { message: 'No hay task_plan para este spec' }) };
    } catch (error: unknown) {
      return { state: 'error', rows: [], message: safeErrorMessage(error) };
    }
  }

  public async getTaskPlan(
    locator: ProjectLocator,
    task_plan_id: string,
    flowCorrelationId?: string,
  ): Promise<TaskPlanRow> {
    return this.safeRead(async () => {
    const correlation_id = flowCorrelationId ?? this.createCorrelationId();
    await this.ensureRuntimeReady(locator);
    const resolved = await this.resolveProject(locator, correlation_id);
    const response = unwrap(await this.callTool('get_task_plan', {
      ...sanitizeLocator(locator),
      ...(resolved.change_id ? { change_id: resolved.change_id } : {}), task_plan_id,
      include_content: true, ...this.traceContext(correlation_id),
    }));
    const artifact = normalizeTaskPlan(response.metadata ?? response);
    if (artifact.task_plan_id !== task_plan_id) throw new Error('MCP-SDD devolvió un artefacto distinto del solicitado.');
    return artifact;
    });
  }

  public async listTasks(
    locator: ProjectLocator,
    specification_id: string,
    status?: string,
    flowCorrelationId?: string,
  ): Promise<TasksResult> {
    const correlation_id = flowCorrelationId ?? this.createCorrelationId();
    try {
      await this.ensureRuntimeReady(locator);
      const resolved = await this.resolveProject(locator, correlation_id);
      const listed = unwrap(await this.callTool('list_tasks', {
        ...sanitizeLocator(locator),
        ...(resolved.change_id ? { change_id: resolved.change_id } : {}),
        specification_id,
        ...(status ? { status } : {}),
        correlation_id,
      }));
      const normalized = normalizeTasksForSpecification(listed, specification_id);
      const rows = normalized.rows;
      return { state: rows.length ? 'ready' : 'empty', rows,
        ...(normalized.diagnostics.length ? { diagnostics: normalized.diagnostics } : {}),
        ...(rows.length ? {} : { message: 'No hay tareas para esta especificación' }) };
    } catch (error: unknown) {
      return { state: 'error', rows: [], message: safeErrorMessage(error) };
    }
  }

  public async getTask(
    locator: ProjectLocator,
    task_id: string,
    flowCorrelationId?: string,
  ): Promise<TaskRow> {
    return this.safeRead(async () => {
    const correlation_id = flowCorrelationId ?? this.createCorrelationId();
    await this.ensureRuntimeReady(locator);
    const resolved = await this.resolveProject(locator, correlation_id);
    const response = unwrap(await this.callTool('get_task', {
      ...sanitizeLocator(locator),
      ...(resolved.change_id ? { change_id: resolved.change_id } : {}),
      task_id,
      ...this.traceContext(correlation_id),
    }));
    const artifact = normalizeTask(response.metadata ?? response);
    if (artifact.task_id !== task_id) throw new Error('MCP-SDD devolvió un artefacto distinto del solicitado.');
    return artifact;
    });
  }
}

export function normalizeRows(envelope: unknown): RequirementRow[] {
  const record = unwrap(envelope);
  const raw = Array.isArray(record.metadata?.requirements)
    ? record.metadata.requirements
    : Array.isArray(record.requirements) ? record.requirements : [];
  if (!Array.isArray(record.metadata?.requirements) && !Array.isArray(record.requirements)) {
    throw new Error('La respuesta MCP-SDD no contiene la lista de requerimientos.');
  }
  const keys = new Set<string>();
  return raw.map((item: unknown) => {
    const normalized = normalizeRequirement(item);
    const version = normalized.version;
    if (keys.has(normalized.requirement_key)) throw new Error('La respuesta MCP-SDD contiene claves duplicadas.');
    keys.add(normalized.requirement_key);
    return normalized;
  });
}

function normalizeRequirement(value: unknown): RequirementRow {
  if (!isRecord(value)) throw new Error('La respuesta MCP-SDD contiene una fila inválida.');
  const version = value.current_version ?? value.version;
  if (!text(value.requirement_id) || typeof value.requirement_key !== 'string' ||
      typeof value.title !== 'string' || !Number.isInteger(version) ||
      typeof value.description !== 'string') {
    throw new Error('La respuesta MCP-SDD no contiene los campos requeridos.');
  }
  return {
    requirement_id: value.requirement_id,
    requirement_key: value.requirement_key, title: value.title, status: nullableText(value.status), version,
    cycle_id: nullableText(value.cycle_id), phase: nullableText(value.phase), agent: nullableText(value.agent),
    created_at: nullableText(value.created_at), updated_at: nullableText(value.updated_at), description: value.description,
    text_markdown: typeof value.text_markdown === 'string' ? value.text_markdown : null,
    text_markdown_sha256: nullableText(value.text_markdown_sha256),
    text_markdown_byte_length: typeof value.text_markdown_byte_length === 'number'
      ? value.text_markdown_byte_length : null,
  };
}

export function tableProjection(row: RequirementRow): Record<string, unknown> {
  return Object.fromEntries(REQUIREMENT_COLUMNS.map((column) => [column, row[column]]));
}

export function normalizeSpecifications(envelope: unknown): SpecificationRow[] {
  const record = unwrap(envelope);
  const raw = Array.isArray(record.metadata?.specifications)
    ? record.metadata.specifications
    : Array.isArray(record.specifications) ? record.specifications : [];
  if (!Array.isArray(record.metadata?.specifications) && !Array.isArray(record.specifications)) {
    throw new Error('La respuesta MCP-SDD no contiene la lista de spec.');
  }
  return raw.map((item: any) => normalizeSpecification(item));
}

export function normalizeSpecificationsForRequirement(
  envelope: unknown,
  requirement_id: string,
): { readonly rows: SpecificationRow[]; readonly diagnostics: string[] } {
  const rows = normalizeSpecifications(envelope);
  const diagnostics: string[] = [];
  const valid = rows.filter((row) => {
    if (!row.requirement_id) {
      diagnostics.push(`specification:${row.specification_id}:missing_requirement_id`);
      return false;
    }
    if (row.requirement_id !== requirement_id) {
      diagnostics.push(`specification:${row.specification_id}:crossed_requirement`);
      return false;
    }
    return true;
  });
  return { rows: valid, diagnostics };
}

function normalizeSpecification(item: any): SpecificationRow {
  if (!isRecord(item)) throw new Error('La respuesta MCP-SDD contiene una spec inválida.');
  const specification_id = nullableText(item.specification_id ?? item.artifact_id);
  if (!specification_id) throw new Error('La respuesta MCP-SDD contiene una spec sin ID.');
  return {
    specification_id,
    requirement_id: nullableText(item.requirement_id),
    spec_key: String(item.spec_key ?? item.artifact_key ?? ''),
    title: String(item.title ?? ''), status: String(item.status ?? ''),
    current_version: Number(item.current_version ?? item.version ?? 1),
    description: String(item.description ?? item.objective ?? item.content ?? ''),
    text_markdown: typeof item.text_markdown === 'string' ? item.text_markdown : null,
    text_markdown_sha256: nullableText(item.text_markdown_sha256),
    text_markdown_byte_length: typeof item.text_markdown_byte_length === 'number' ? item.text_markdown_byte_length : null,
    requirement_ids: Array.isArray(item.requirement_ids) ? item.requirement_ids.filter((value: unknown): value is string => typeof value === 'string') : [],
    metadata_json: isRecord(item.metadata_json) ? item.metadata_json : {},
    approved_at: nullableText(item.approved_at),
  };
}

export function normalizeTaskPlans(envelope: unknown): TaskPlanRow[] {
  const record = unwrap(envelope);
  const raw = Array.isArray(record.metadata?.task_plans)
    ? record.metadata.task_plans
    : Array.isArray(record.task_plans) ? record.task_plans : [];
  if (!Array.isArray(record.metadata?.task_plans) && !Array.isArray(record.task_plans)) {
    throw new Error('La respuesta MCP-SDD no contiene la lista de task plans.');
  }
  return raw.map((item: any) => normalizeTaskPlan(item));
}

export function normalizeTaskPlansForSpecification(
  envelope: unknown,
  specification_id: string,
): { readonly rows: TaskPlanRow[]; readonly diagnostics: string[] } {
  const rows = normalizeTaskPlans(envelope);
  const diagnostics: string[] = [];
  const valid = rows.filter((row) => {
    if (row.specification_id !== specification_id) {
      diagnostics.push(`task_plan:${row.task_plan_id}:crossed_specification`);
      return false;
    }
    return true;
  });
  return { rows: valid, diagnostics };
}

function normalizeTaskPlan(item: any): TaskPlanRow {
  if (!isRecord(item)) throw new Error('La respuesta MCP-SDD contiene un task plan inválido.');
  const task_plan_id = nullableText(item.task_plan_id ?? item.artifact_id);
  if (!task_plan_id) throw new Error('La respuesta MCP-SDD contiene un task plan sin ID.');
  return {
    task_plan_id,
    specification_id: nullableText(item.specification_id) ?? '', plan_key: String(item.plan_key ?? ''),
    title: String(item.title ?? ''), objective: String(item.objective ?? ''),
    status: String(item.status ?? ''), current_version: Number(item.current_version ?? item.version ?? 1),
    text_markdown: typeof item.text_markdown === 'string' ? item.text_markdown : null,
    text_markdown_sha256: nullableText(item.text_markdown_sha256),
    text_markdown_byte_length: typeof item.text_markdown_byte_length === 'number' ? item.text_markdown_byte_length : null,
    metadata_json: isRecord(item.metadata_json) ? item.metadata_json : {},
    created_at: nullableText(item.created_at),
    updated_at: nullableText(item.updated_at),
  };
}

export function normalizeTasks(envelope: unknown): TaskRow[] {
  const record = unwrap(envelope);
  const raw = Array.isArray(record.metadata?.tasks)
    ? record.metadata.tasks
    : Array.isArray(record.tasks) ? record.tasks : [];
  if (!Array.isArray(record.metadata?.tasks) && !Array.isArray(record.tasks)) {
    throw new Error('La respuesta MCP-SDD no contiene la lista de tareas.');
  }
  return raw.map((item: unknown) => normalizeTask(item));
}

export function normalizeTasksForSpecification(
  envelope: unknown,
  specification_id: string,
): { readonly rows: TaskRow[]; readonly diagnostics: string[] } {
  const rows = normalizeTasks(envelope);
  const diagnostics: string[] = [];
  const valid = rows.filter((row) => {
    if (row.specification_id !== specification_id) {
      diagnostics.push(`task:${row.task_id}:crossed_specification`);
      return false;
    }
    return true;
  });
  return { rows: valid, diagnostics };
}

function normalizeTask(item: unknown): TaskRow {
  if (!isRecord(item)) throw new Error('La respuesta MCP-SDD contiene una tarea inválida.');
  const task_id = nullableText(item.task_id ?? item.artifact_id);
  if (!task_id) throw new Error('La respuesta MCP-SDD contiene una tarea sin ID.');
  return {
    task_id,
    task_plan_id: String(item.task_plan_id ?? ''),
    specification_id: String(item.specification_id ?? ''),
    task_key: String(item.task_key ?? ''),
    title: String(item.title ?? ''),
    objective: String(item.objective ?? ''),
    status: String(item.status ?? ''),
    current_version: Number(item.current_version ?? item.version ?? 1),
    input_artifacts: Array.isArray(item.input_artifacts) ? item.input_artifacts : [],
    expected_outputs: Array.isArray(item.expected_outputs) ? item.expected_outputs : [],
    acceptance_checks: Array.isArray(item.acceptance_checks) ? item.acceptance_checks : [],
    traceability: Array.isArray(item.traceability) ? item.traceability : [],
    in_scope: Array.isArray(item.in_scope) ? item.in_scope : [],
    out_of_scope: Array.isArray(item.out_of_scope) ? item.out_of_scope : [],
    required_skills: Array.isArray(item.required_skills) ? item.required_skills : [],
    implementation_notes: nullableText(item.implementation_notes),
    rejection_reason: nullableText(item.rejection_reason),
    failure_handling: Array.isArray(item.failure_handling) ? item.failure_handling : [],
    code_examples: Array.isArray(item.code_examples) ? item.code_examples : [],
    created_at: nullableText(item.created_at),
    updated_at: nullableText(item.updated_at),
  };
}

function unwrap(value: unknown): Record<string, any> {
  if (!isRecord(value)) throw new Error('Respuesta MCP-SDD inválida.');
  if (value.ok === false && value.error_code === 'PROJECT_NOT_FOUND') throw new ProjectNotRegisteredError();
  if (value.isError === true || value.ok === false) throw new Error('MCP-SDD rechazó la consulta. Revisa el estado del runtime.');
  if (Array.isArray(value.content)) {
    const textPart = value.content.find((part: unknown) => isRecord(part) && typeof part.text === 'string');
    if (textPart) {
      let parsed: unknown;
      try { parsed = JSON.parse(textPart.text); }
      catch { throw new SafeReadError('MCP-SDD rechazó la consulta. Revisa el estado del runtime.'); }
      return unwrap(parsed);
    }
  }
  if (value.ok === false) throw new Error('MCP-SDD rechazó la consulta. Revisa el estado del runtime.');
  return value;
}

function sanitizeLocator(locator: ProjectLocator): ProjectLocator {
  const project_name = nullableText(locator.project_name);
  if (!project_name) throw new Error('project_name is required to identify a project.');
  return { project_name: sanitizeSensitiveText(project_name) };
}

function safeErrorMessage(error: unknown): string {
  if (error instanceof SafeReadError || error instanceof ProjectNotRegisteredError) return error.message;
  const raw = error instanceof Error ? error.message : '';
  // Only locally generated, bounded diagnostics may reach the UI. Backend text is untrusted.
  if (raw === 'Runtime configuration invalid.'
    || /^Runtime access blocked: [a-z0-9_,.-]{1,120}$/i.test(raw)
    || /^MCP-SDD no anuncia la tool de lectura «[a-z_]{1,64}»\.$/.test(raw)
    || /^MCP-SDD runtime (?:agotó el tiempo de espera|no disponible)\.$/.test(raw)
    || raw === 'MCP-SDD rechazó la consulta. Revisa el estado del runtime.') {
    return `${raw} Pulsa «Reintentar».`;
  }
  return 'No se pudo consultar MCP-SDD. Revisa la disponibilidad del runtime y pulsa «Reintentar».';
}

function sanitizeSensitiveText(value: string): string {
  return value
    .replace(/(https?|postgres(?:ql)?|mysql):\/\/([^\s/:]+):([^@\s]+)@/gi, '$1://[redacted]@')
    .replace(/([?&](?:token|password|secret|api[_-]?key|dsn|cookie)=)[^&\s]*/gi, '$1[redacted]')
    .replace(/("?(?:password|token|secret|api[_-]?key|cookie|authorization|dsn)"?\s*:\s*")[^"]*(")/gi, '$1[redacted]$2')
    .replace(/(authorization|cookie|set-cookie)\s*[:=]\s*[^\s]+/gi, '$1=[redacted]')
    .replace(/bearer(?:\s+|-)[a-z0-9._~+/=-]+/gi, 'Bearer [redacted]');
}

function isRecord(value: unknown): value is Record<string, any> {
  return typeof value === 'object' && value !== null;
}
function text(value: unknown): string | null { return typeof value === 'string' && value.trim() ? value.trim() : null; }
function nullableText(value: unknown): string | null { return text(value); }

function toolFamily(tool: string): string {
  if (tool === 'resolve_project' || tool.startsWith('list_requirements') || tool.startsWith('get_requirement')) {
    return 'project';
  }
  if (tool.includes('specification')) return 'spec';
  if (tool.includes('task_plan') || tool.includes('task')) return 'design_task';
  return 'unknown';
}

function safeResultCount(tool: string, result: Record<string, any>): number | undefined {
  const key = tool.includes('specification') ? 'specifications'
    : tool.includes('task') && !tool.includes('task_plan') ? 'tasks'
    : tool.includes('task_plan') ? 'task_plans'
      : tool.includes('requirement') ? 'requirements' : undefined;
  if (!key) return undefined;
  const candidates: Record<string, any>[] = [result];
  if (isRecord(result.structuredContent)) candidates.push(result.structuredContent);
  if (Array.isArray(result.content)) {
    for (const part of result.content) {
      if (!isRecord(part) || typeof part.text !== 'string') continue;
      try {
        const parsed: unknown = JSON.parse(part.text);
        if (isRecord(parsed)) candidates.push(parsed);
      } catch {
        continue;
      }
    }
  }
  for (const candidate of candidates) {
    const values = candidate.metadata?.[key] ?? candidate[key];
    if (Array.isArray(values)) return values.length;
  }
  return undefined;
}

function safeErrorCode(value: unknown): string | undefined {
  return typeof value === 'string' && /^[A-Z0-9_.-]{1,64}$/.test(value) ? value : undefined;
}

export function createDefaultRequirementsClient(settings: {
  get<T>(section: string, defaultValue: T): T;
}, output?: RequirementsLogSink, workspacePathForProject?: (projectName: string) => string | undefined): RequirementsMcpClient {
  const config = resolveMcpSddRuntimeConfig(settings);
  let cachedProbes: Awaited<ReturnType<typeof probeDeclaredMcpServers>> | undefined;
  let checkedAt = 0;
  let probing: Promise<Awaited<ReturnType<typeof probeDeclaredMcpServers>>> | undefined;
  const runtimePreflight: RuntimePreflight = async (locator) => {
    if (config.configurationError) throw new Error('Runtime configuration invalid.');
    if (!cachedProbes || Date.now() - checkedAt > 30000) {
      probing ??= probeDeclaredMcpServers(config);
      try {
        cachedProbes = await probing;
        checkedAt = Date.now();
      } finally { probing = undefined; }
    }
    const probes = cachedProbes;
    const mandatoryFailure = probes.find((probe) => probe.mandatory && !probe.result.ok);
    if (mandatoryFailure) throw new Error(`Runtime health gate blocked: ${mandatoryFailure.result.message}`);
    const workspace = locator?.project_name
      ? workspacePathForProject?.(locator.project_name) ?? ''
      : config.repoPath;
    const allowedWorkspaces = config.servers
      .filter((server) => server.mandatory)
      .map((server) => server.cwd ?? config.repoPath)
      .filter((cwd): cwd is string => Boolean(cwd));
    const access = diagnoseMcpAgentAccess(
      REQUIREMENTS_AGENT,
      workspace ?? 'unknown',
      probes.filter((probe) => probe.mandatory && probe.result.ok)
        .flatMap((probe) => probe.result.catalog.requiredToolMarkers),
      new Set(probes.filter((probe) => probe.mandatory && probe.result.ok)
        .flatMap((probe) => probe.result.catalog.availableToolNames)),
      allowedWorkspaces,
    );
    if (!access.access) throw new Error(`Runtime access blocked: ${access.blocked_reason}`);
    return new Set(probes.filter((probe) => probe.mandatory && probe.result.ok)
      .flatMap((probe) => probe.result.catalog.availableToolNames));
  };
  return new RequirementsMcpClient(createStdioCaller(config), undefined, runtimePreflight, output);
}

export function createStdioCaller(config: McpSddRuntimeConfig): ToolCaller {
  let client: Client | undefined;
  let connecting: Promise<Client> | undefined;
  let disposed = false;
  const connect = async (): Promise<Client> => {
    if (disposed) throw new Error('MCP-SDD runtime no disponible.');
    if (client) return client;
    connecting ??= (async () => {
      const next = new Client({ name: 'plugin_sdd_v02', version: '0.0.20' });
      const env = Object.fromEntries(Object.entries(process.env)
        .filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
      if (config.repoPath) env.PYTHONPATH = [join(config.repoPath, 'src'), env.PYTHONPATH]
        .filter(Boolean).join(delimiter);
      const transport = new StdioClientTransport({
        command: config.pythonCommand,
        args: ['-m', config.moduleName, ...config.additionalArgs],
        cwd: config.repoPath,
        env,
        stderr: 'pipe',
      });
      try {
        await next.connect(transport, { timeout: config.healthTimeoutMs });
        if (disposed) {
          await next.close();
          throw new Error('MCP-SDD runtime no disponible.');
        }
        client = next;
        return next;
      } catch (error) {
        await next.close().catch(() => undefined);
        throw error;
      }
    })();
    try { return await connecting; }
    finally { connecting = undefined; }
  };
  const caller = (async (tool, input) => {
    const active = await connect();
    try {
      return await active.callTool({ name: tool, arguments: { payload: input } }, undefined,
        { timeout: config.healthTimeoutMs });
    } catch (error) {
      if (client === active) client = undefined;
      await active.close().catch(() => undefined);
      throw error;
    }
  }) as ToolCaller;
  caller.dispose = async () => {
    disposed = true;
    await connecting?.catch(() => undefined);
    const active = client;
    client = undefined;
    if (active) await active.close().catch(() => undefined);
  };
  return caller;
}
