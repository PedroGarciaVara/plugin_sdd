import { win32 } from 'node:path';

export const HOST_ACCESS_SURFACES = ['filesystem', 'terminal', 'mcp', 'postgresql'] as const;
export type HostAccessSurface = (typeof HOST_ACCESS_SURFACES)[number];

export const HOST_ACCESS_STATUSES = ['declared', 'effective', 'absent', 'blocked'] as const;
export type HostAccessStatus = (typeof HOST_ACCESS_STATUSES)[number];

export const HOST_ACCESS_CAUSES = [
  'root',
  'permission',
  'tool',
  'terminal',
  'session',
  'process',
  'catalog',
  'db',
] as const;
export type HostAccessCause = (typeof HOST_ACCESS_CAUSES)[number];

export type HostAccessEvidenceOutcome = 'pass' | 'fail' | 'not_checked';
export type HostAccessExecutionMode = 'normal' | 'degraded';
export type HostAccessExecutionAttribution = 'standard' | 'degraded-contingency';

export interface HostAccessRootReference {
  readonly id: string;
  readonly path: string;
}

export interface HostAccessWorkspaceFolderLike {
  readonly name?: string;
  readonly uri: {
    readonly fsPath: string;
  };
}

export type HostAccessRootResolutionStatus = 'authorized' | 'root_not_opened';

export interface HostAccessUnauthorizedCandidate {
  readonly path: string;
  readonly canonicalPath: string;
  readonly status: 'root_not_opened';
  readonly reason: 'root_not_opened';
}

export interface HostAccessRootResolution {
  readonly openRoots: readonly HostAccessRootReference[];
  readonly authorizedRoots: readonly HostAccessRootReference[];
  readonly configuredCwd: string | null;
  readonly configuredCwdCanonical: string | null;
  readonly configuredCwdStatus: HostAccessRootResolutionStatus | 'not_configured';
  readonly unauthorizedCandidates: readonly HostAccessUnauthorizedCandidate[];
}

export function recalculateHostAccessRoots(
  workspaceFolders: readonly HostAccessWorkspaceFolderLike[] | null | undefined,
  configuredCwd: string | null = null,
  candidatePaths: readonly string[] = [],
): HostAccessRootResolution {
  const openRoots = normalizeWorkspaceRoots(workspaceFolders ?? []);
  const authorizedRoots = openRoots.map((root) => ({ ...root }));
  const normalizedCwd = normalizePathText(configuredCwd);
  const configuredCwdCanonical = normalizedCwd === null ? null : canonicalizeWindowsPath(normalizedCwd);
  const configuredCwdStatus = configuredCwdCanonical === null
    ? 'not_configured'
    : isAuthorizedWindowsPath(configuredCwdCanonical, openRoots)
      ? 'authorized'
      : 'root_not_opened';
  const unauthorizedCandidates = uniquePathTexts(candidatePaths)
    .map((candidate) => {
      const canonicalPath = canonicalizeWindowsPath(candidate);
      return { path: candidate, canonicalPath };
    })
    .filter(({ canonicalPath }) => !isAuthorizedWindowsPath(canonicalPath, openRoots))
    .map(({ path, canonicalPath }) => ({
      path,
      canonicalPath,
      status: 'root_not_opened' as const,
      reason: 'root_not_opened' as const,
    }));

  return {
    openRoots,
    authorizedRoots,
    configuredCwd: normalizedCwd,
    configuredCwdCanonical,
    configuredCwdStatus,
    unauthorizedCandidates,
  };
}

export function canonicalizeWindowsPath(value: string): string {
  const normalized = win32.normalize(value.trim().replaceAll('/', '\\'));
  const withoutTrailingSeparator = normalized.length > 3 && normalized.endsWith('\\')
    ? normalized.replace(/[\\]+$/u, '')
    : normalized;
  return withoutTrailingSeparator.toLowerCase();
}

export function isWindowsPathWithinRoot(candidatePath: string, rootPath: string): boolean {
  const candidate = canonicalizeWindowsPath(candidatePath);
  const root = canonicalizeWindowsPath(rootPath);
  return isPathWithinRoot(candidate, root);
}

function normalizeWorkspaceRoots(
  workspaceFolders: readonly HostAccessWorkspaceFolderLike[],
): readonly HostAccessRootReference[] {
  const seen = new Set<string>();
  const ids = new Map<string, number>();
  return workspaceFolders.flatMap((folder, index) => {
    const rawPath = folder?.uri?.fsPath;
    if (typeof rawPath !== 'string' || rawPath.trim().length === 0) return [];
    const path = normalizePathText(rawPath);
    if (path === null) return [];
    const canonicalPath = canonicalizeWindowsPath(path);
    if (!win32.isAbsolute(canonicalPath) || seen.has(canonicalPath)) return [];
    seen.add(canonicalPath);
    const baseId = normalizePathText(folder.name) ?? `workspace-root-${index + 1}`;
    const occurrence = (ids.get(baseId) ?? 0) + 1;
    ids.set(baseId, occurrence);
    return [{
      id: occurrence === 1 ? baseId : `${baseId}-${occurrence}`,
      path,
    }];
  });
}

function isAuthorizedWindowsPath(
  candidatePath: string,
  roots: readonly HostAccessRootReference[],
): boolean {
  return roots.some((root) => isPathWithinRoot(candidatePath, canonicalizeWindowsPath(root.path)));
}

function isPathWithinRoot(candidatePath: string, rootPath: string): boolean {
  if (!win32.isAbsolute(candidatePath) || !win32.isAbsolute(rootPath)) return false;
  return candidatePath === rootPath
    || candidatePath.startsWith(rootPath.endsWith('\\') ? rootPath : `${rootPath}\\`);
}

function uniquePathTexts(values: readonly string[]): readonly string[] {
  const seen = new Set<string>();
  return values.flatMap((value) => {
    const normalized = normalizePathText(value);
    if (normalized === null) return [];
    const canonicalPath = canonicalizeWindowsPath(normalized);
    if (seen.has(canonicalPath)) return [];
    seen.add(canonicalPath);
    return [normalized];
  });
}

function normalizePathText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? win32.normalize(trimmed.replaceAll('/', '\\')) : null;
}

export interface HostAccessEvidenceInput {
  readonly outcome: HostAccessEvidenceOutcome;
  readonly summary?: string | null;
  readonly location?: string | null;
}

export interface SanitizedHostAccessEvidence {
  readonly outcome: HostAccessEvidenceOutcome;
  readonly summary: string | null;
  readonly location: string | null;
  readonly sanitized: true;
}

export interface HostAccessCapabilityInput {
  readonly capability: string;
  readonly status: HostAccessStatus;
  readonly cause?: HostAccessCause | null;
  readonly evidence: HostAccessEvidenceInput;
}

export interface HostAccessCapabilityAudit {
  readonly surface: HostAccessSurface;
  readonly capability: string;
  readonly status: HostAccessStatus;
  readonly cause: HostAccessCause | null;
  readonly evidence: SanitizedHostAccessEvidence;
}

export const HOST_ACCESS_DECLARATION_SOURCES = ['frontmatter', 'configuration', 'manifest'] as const;
export type HostAccessDeclarationSource = (typeof HOST_ACCESS_DECLARATION_SOURCES)[number];

export interface HostAccessCapabilityDeclarationInput {
  readonly surface: HostAccessSurface;
  readonly capability: string;
  readonly source: HostAccessDeclarationSource;
  readonly critical?: boolean;
}

export interface HostAccessRuntimeEvidenceInput {
  readonly surface: HostAccessSurface;
  readonly capability: string;
  readonly evidence: HostAccessEvidenceInput;
  readonly cause?: HostAccessCause | null;
}

export interface HostAccessCapabilityReconciliationInput {
  readonly declarations: readonly HostAccessCapabilityDeclarationInput[];
  readonly runtimeEvidence: readonly HostAccessRuntimeEvidenceInput[];
}

export type HostAccessSurfaceMatrixInput = {
  readonly [surface in HostAccessSurface]: readonly HostAccessCapabilityInput[];
};

export type HostAccessSurfaceMatrix = {
  readonly [surface in HostAccessSurface]: readonly HostAccessCapabilityAudit[];
};

export interface HostAccessAuditRowInput {
  readonly agent: string;
  readonly session: string;
  readonly phase: string;
  readonly root: HostAccessRootReference;
  readonly capabilities: HostAccessSurfaceMatrixInput;
}

export interface HostAccessAuditRow {
  readonly agent: string;
  readonly session: string;
  readonly phase: string;
  readonly root: HostAccessRootReference;
  readonly capabilities: HostAccessSurfaceMatrix;
}

export interface HostAccessAuditMatrixInput {
  readonly mode: HostAccessExecutionMode;
  readonly degradedReason?: string | null;
  readonly rows: readonly HostAccessAuditRowInput[];
}

export interface HostAccessAuditMatrix {
  readonly schemaVersion: 1;
  readonly execution: {
    readonly mode: HostAccessExecutionMode;
    readonly attribution: HostAccessExecutionAttribution;
    readonly reason: string | null;
  };
  readonly rows: readonly HostAccessAuditRow[];
}

export type HostAccessDecisionStatus = 'allowed' | 'blocked' | 'degraded';
export type HostAccessDecisionReason =
  | 'none'
  | 'capability_absent'
  | 'capability_not_effective'
  | 'host_blocked'
  | 'degraded_contingency';

export interface HostAccessRequiredCapability {
  readonly surface: HostAccessSurface;
  readonly capability: string;
  readonly critical?: boolean;
}

export interface HostAccessDecisionIssue {
  readonly surface: HostAccessSurface;
  readonly capability: string;
  readonly critical: boolean;
  readonly status: HostAccessStatus | 'absent';
  readonly reason: Exclude<HostAccessDecisionReason, 'none' | 'degraded_contingency'>;
  readonly cause: HostAccessCause;
}

export interface HostAccessExecutionDecisionInput {
  readonly execution: HostAccessAuditMatrix['execution'];
  readonly capabilities: HostAccessSurfaceMatrix;
  readonly required: readonly HostAccessRequiredCapability[];
}

export interface HostAccessExecutionDecision {
  readonly allowed: boolean;
  readonly status: HostAccessDecisionStatus;
  readonly mode: HostAccessExecutionMode;
  readonly attribution: HostAccessExecutionAttribution;
  readonly executionReason: string | null;
  readonly reason: HostAccessDecisionReason;
  readonly cause: HostAccessCause | null;
  readonly surface: HostAccessSurface | null;
  readonly capability: string | null;
  readonly message: string;
  readonly issues: readonly HostAccessDecisionIssue[];
}

const SURFACE_SPECIFIC_CAUSES: Readonly<Record<HostAccessSurface, readonly HostAccessCause[]>> = {
  filesystem: ['root', 'permission', 'tool', 'session', 'process'],
  terminal: ['root', 'permission', 'tool', 'terminal', 'session', 'process'],
  mcp: ['root', 'permission', 'tool', 'session', 'process', 'catalog'],
  postgresql: ['root', 'permission', 'tool', 'session', 'process', 'db'],
};

const DEFAULT_ABSENCE_CAUSES: Readonly<Record<HostAccessSurface, HostAccessCause>> = {
  filesystem: 'tool',
  terminal: 'terminal',
  mcp: 'catalog',
  postgresql: 'db',
};

export function reconcileHostAccessCapabilities(
  input: unknown,
): HostAccessSurfaceMatrix {
  if (!isRecord(input)) {
    throw new Error('La reconciliacion de capacidades debe ser un objeto.');
  }
  if (!Array.isArray(input.declarations)) {
    throw new Error('declarations debe ser un array.');
  }
  if (!Array.isArray(input.runtimeEvidence)) {
    throw new Error('runtimeEvidence debe ser un array.');
  }

  const states = new Map<string, ReconciliationState>();
  for (const [index, declaration] of input.declarations.entries()) {
    addDeclaration(states, declaration, `declarations[${index}]`);
  }
  for (const [index, evidence] of input.runtimeEvidence.entries()) {
    addRuntimeEvidence(states, evidence, `runtimeEvidence[${index}]`);
  }

  const capabilities = {} as { [surface in HostAccessSurface]: HostAccessCapabilityAudit[] };
  for (const surface of HOST_ACCESS_SURFACES) {
    capabilities[surface] = [...states.values()]
      .filter((state) => state.surface === surface)
      .map((state) => buildCapabilityAudit(state));
  }
  return capabilities;
}

export function evaluateHostAccessExecution(
  input: HostAccessExecutionDecisionInput,
): HostAccessExecutionDecision {
  const execution = validateExecutionMetadata(input.execution);
  const required = input.required.map((entry, index) => normalizeRequiredCapability(entry, index));
  const issues = required.flatMap((requirement) => {
    const capability = input.capabilities[requirement.surface]
      .find((entry) => entry.capability.toLowerCase() === requirement.capability.toLowerCase());
    const status = capability?.status ?? 'absent';
    if (status === 'effective') return [];

    return [{
      surface: requirement.surface,
      capability: requirement.capability,
      critical: requirement.critical,
      status,
      reason: status === 'absent'
        ? 'capability_absent' as const
        : status === 'blocked'
          ? 'host_blocked' as const
          : 'capability_not_effective' as const,
      cause: capability?.cause ?? DEFAULT_ABSENCE_CAUSES[requirement.surface],
    }];
  });
  const criticalIssue = issues.find((issue) => issue.critical);

  if (criticalIssue !== undefined) {
    return {
      allowed: false,
      status: 'blocked',
      mode: execution.mode,
      attribution: execution.attribution,
      executionReason: execution.reason,
      reason: criticalIssue.reason,
      cause: criticalIssue.cause,
      surface: criticalIssue.surface,
      capability: criticalIssue.capability,
      message: buildDecisionMessage(criticalIssue),
      issues,
    };
  }

  if (execution.mode === 'degraded') {
    return {
      allowed: true,
      status: 'degraded',
      mode: execution.mode,
      attribution: execution.attribution,
      executionReason: execution.reason,
      reason: 'degraded_contingency',
      cause: null,
      surface: null,
      capability: null,
      message: 'HOST_ACCESS_DEGRADED: execution is allowed only with effective critical capabilities; no bypass granted.',
      issues,
    };
  }

  return {
    allowed: true,
    status: 'allowed',
    mode: execution.mode,
    attribution: execution.attribution,
    executionReason: null,
    reason: 'none',
    cause: null,
    surface: null,
    capability: null,
    message: 'HOST_ACCESS_ALLOWED: all required critical capabilities are effective.',
    issues,
  };
}

function validateExecutionMetadata(
  execution: HostAccessAuditMatrix['execution'],
): HostAccessAuditMatrix['execution'] {
  if (!isRecord(execution) || !isHostAccessExecutionMode(execution.mode)) {
    throw new Error('execution debe declarar un modo normal o degraded.');
  }
  const expectedAttribution = execution.mode === 'degraded'
    ? 'degraded-contingency'
    : 'standard';
  if (execution.attribution !== expectedAttribution) {
    throw new Error('execution.attribution no puede atribuir un modo degradado al agente obligatorio.');
  }
  const reason = execution.reason == null ? null : sanitizeRequiredText(execution.reason, 'execution.reason');
  if (execution.mode === 'degraded' && reason === null) {
    throw new Error('execution.reason es obligatorio en modo degraded.');
  }
  if (execution.mode === 'normal' && reason !== null) {
    throw new Error('execution.reason solo puede existir en modo degraded.');
  }
  return {
    mode: execution.mode,
    attribution: expectedAttribution,
    reason,
  };
}

function normalizeRequiredCapability(
  input: HostAccessRequiredCapability,
  index: number,
): Required<HostAccessRequiredCapability> {
  if (!isRecord(input)) {
    throw new Error(`required[${index}] debe ser un objeto.`);
  }
  const surface = normalizeSurface(input.surface, `required[${index}].surface`);
  const capability = sanitizeRequiredText(input.capability, `required[${index}].capability`);
  if (input.critical != null && typeof input.critical !== 'boolean') {
    throw new Error(`required[${index}].critical debe ser booleano.`);
  }
  return { surface, capability, critical: input.critical !== false };
}

function buildDecisionMessage(issue: HostAccessDecisionIssue): string {
  return sanitizeText(
    `HOST_ACCESS_BLOCKED: ${issue.reason}; cause=${issue.cause}; surface=${issue.surface}; capability=${issue.capability}. Action: verify the declared capability and its host evidence before retrying.`,
    'decision.message',
  );
}

interface ReconciliationState {
  readonly surface: HostAccessSurface;
  readonly capability: string;
  declared: boolean;
  critical: boolean;
  runtimeEvidence: SanitizedHostAccessEvidence | null;
  runtimeCause: HostAccessCause | null;
  runtimeRank: number;
}

function addDeclaration(
  states: Map<string, ReconciliationState>,
  input: unknown,
  field: string,
): void {
  if (!isRecord(input)) {
    throw new Error(`${field} debe ser un objeto.`);
  }
  const surface = normalizeSurface(input.surface, `${field}.surface`);
  const capability = sanitizeRequiredText(input.capability, `${field}.capability`);
  if (!isHostAccessDeclarationSource(input.source)) {
    throw new Error(`${field}.source no es una fuente declarada valida.`);
  }
  if (input.critical != null && typeof input.critical !== 'boolean') {
    throw new Error(`${field}.critical debe ser booleano.`);
  }

  const key = reconciliationKey(surface, capability);
  const current = states.get(key);
  if (current === undefined) {
    states.set(key, {
      surface,
      capability,
      declared: true,
      critical: input.critical !== false,
      runtimeEvidence: null,
      runtimeCause: null,
      runtimeRank: 0,
    });
    return;
  }
  current.declared = true;
  current.critical = current.critical && input.critical !== false;
}

function addRuntimeEvidence(
  states: Map<string, ReconciliationState>,
  input: unknown,
  field: string,
): void {
  if (!isRecord(input)) {
    throw new Error(`${field} debe ser un objeto.`);
  }
  const surface = normalizeSurface(input.surface, `${field}.surface`);
  const capability = sanitizeRequiredText(input.capability, `${field}.capability`);
  if (!isRecord(input.evidence)) {
    throw new Error(`${field}.evidence debe ser un objeto.`);
  }
  const evidence = sanitizeEvidence(input.evidence, field);
  const cause = input.cause == null ? null : input.cause;
  if (cause !== null) {
    if (!isHostAccessCause(cause)) {
      throw new Error(`${field}.cause no es valida.`);
    }
    if (!SURFACE_SPECIFIC_CAUSES[surface].includes(cause)) {
      throw new Error(`${field}.cause no corresponde a la superficie ${surface}.`);
    }
  }
  if (evidence.outcome === 'pass' && cause !== null) {
    throw new Error(`${field}.cause debe ser null para evidencia pass.`);
  }

  const key = reconciliationKey(surface, capability);
  const current = states.get(key) ?? {
    surface,
    capability,
    declared: false,
    critical: true,
    runtimeEvidence: null,
    runtimeCause: null,
    runtimeRank: 0,
  };
  const rank = evidenceRank(evidence.outcome);
  if (rank >= current.runtimeRank) {
    current.runtimeEvidence = evidence;
    current.runtimeCause = cause;
    current.runtimeRank = rank;
  }
  states.set(key, current);
}

function buildCapabilityAudit(state: ReconciliationState): HostAccessCapabilityAudit {
  const evidence = state.runtimeEvidence ?? {
    outcome: 'not_checked' as const,
    summary: null,
    location: null,
    sanitized: true as const,
  };
  const status: HostAccessStatus = !state.declared
    ? 'absent'
    : evidence.outcome === 'pass'
      ? 'effective'
      : evidence.outcome === 'fail' && state.critical
        ? 'blocked'
        : 'declared';
  const cause = status === 'absent' || status === 'blocked'
    ? state.runtimeCause ?? DEFAULT_ABSENCE_CAUSES[state.surface]
    : null;
  return {
    surface: state.surface,
    capability: state.capability,
    status,
    cause,
    evidence,
  };
}

function normalizeSurface(value: unknown, field: string): HostAccessSurface {
  if (typeof value !== 'string' || !HOST_ACCESS_SURFACES.includes(value as HostAccessSurface)) {
    throw new Error(`${field} no es una superficie valida.`);
  }
  return value as HostAccessSurface;
}

function reconciliationKey(surface: HostAccessSurface, capability: string): string {
  return `${surface}:${capability.toLowerCase()}`;
}

function evidenceRank(outcome: HostAccessEvidenceOutcome): number {
  return outcome === 'fail' ? 3 : outcome === 'pass' ? 2 : 1;
}

function isHostAccessDeclarationSource(value: unknown): value is HostAccessDeclarationSource {
  return typeof value === 'string'
    && HOST_ACCESS_DECLARATION_SOURCES.includes(value as HostAccessDeclarationSource);
}

export function createHostAccessAuditMatrix(input: unknown): HostAccessAuditMatrix {
  if (!isRecord(input)) {
    throw new Error('La matriz de acceso del host debe ser un objeto.');
  }

  const mode = input.mode;
  if (!isHostAccessExecutionMode(mode)) {
    throw new Error('mode debe ser normal o degraded.');
  }

  const reason = input.degradedReason == null ? null : sanitizeRequiredText(input.degradedReason, 'degradedReason');
  if (mode === 'degraded' && reason === null) {
    throw new Error('degradedReason es obligatorio en modo degraded.');
  }
  if (mode === 'normal' && reason !== null) {
    throw new Error('degradedReason solo puede existir en modo degraded.');
  }
  if (!Array.isArray(input.rows) || input.rows.length === 0) {
    throw new Error('rows debe contener al menos una fila de auditoria.');
  }

  return {
    schemaVersion: 1,
    execution: {
      mode,
      attribution: mode === 'degraded' ? 'degraded-contingency' : 'standard',
      reason,
    },
    rows: input.rows.map((row, index) => normalizeRow(row, index)),
  };
}

function normalizeRow(input: unknown, index: number): HostAccessAuditRow {
  if (!isRecord(input)) {
    throw new Error(`rows[${index}] debe ser un objeto.`);
  }
  if (!isRecord(input.root)) {
    throw new Error(`rows[${index}].root debe ser un objeto.`);
  }
  if (!isRecord(input.capabilities)) {
    throw new Error(`rows[${index}].capabilities debe ser un objeto.`);
  }
  if (!hasExactKeys(input.capabilities, HOST_ACCESS_SURFACES)) {
    throw new Error(`rows[${index}].capabilities debe separar exactamente filesystem, terminal, mcp y postgresql.`);
  }

  const capabilities = {} as { [surface in HostAccessSurface]: HostAccessCapabilityAudit[] };
  for (const surface of HOST_ACCESS_SURFACES) {
    const entries = input.capabilities[surface];
    if (!Array.isArray(entries)) {
      throw new Error(`rows[${index}].capabilities.${surface} debe ser un array.`);
    }
    capabilities[surface] = entries.map((entry, entryIndex) =>
      normalizeCapability(entry, surface, `rows[${index}].capabilities.${surface}[${entryIndex}]`));
  }

  return {
    agent: sanitizeRequiredText(input.agent, `rows[${index}].agent`),
    session: sanitizeRequiredText(input.session, `rows[${index}].session`),
    phase: sanitizeRequiredText(input.phase, `rows[${index}].phase`),
    root: {
      id: sanitizeRequiredText(input.root.id, `rows[${index}].root.id`),
      path: sanitizeRequiredText(input.root.path, `rows[${index}].root.path`),
    },
    capabilities,
  };
}

function normalizeCapability(
  input: unknown,
  surface: HostAccessSurface,
  field: string,
): HostAccessCapabilityAudit {
  if (!isRecord(input)) {
    throw new Error(`${field} debe ser un objeto.`);
  }
  if (!isHostAccessStatus(input.status)) {
    throw new Error(`${field}.status no es valido.`);
  }
  if (!isRecord(input.evidence)) {
    throw new Error(`${field}.evidence debe ser un objeto.`);
  }

  const cause = input.cause == null ? null : input.cause;
  if (input.status === 'declared' || input.status === 'effective') {
    if (cause !== null) {
      throw new Error(`${field}.cause debe ser null para estados declarada o efectiva.`);
    }
  } else {
    if (!isHostAccessCause(cause)) {
      throw new Error(`${field}.cause es obligatoria para estados ausente o bloqueada.`);
    }
    if (!SURFACE_SPECIFIC_CAUSES[surface].includes(cause)) {
      throw new Error(`${field}.cause no corresponde a la superficie ${surface}.`);
    }
  }

  return {
    surface,
    capability: sanitizeRequiredText(input.capability, `${field}.capability`),
    status: input.status,
    cause,
    evidence: sanitizeEvidence(input.evidence, field),
  };
}

function sanitizeEvidence(input: Record<string, unknown>, field: string): SanitizedHostAccessEvidence {
  if (!isEvidenceOutcome(input.outcome)) {
    throw new Error(`${field}.evidence.outcome no es valido.`);
  }
  return {
    outcome: input.outcome,
    summary: sanitizeOptionalText(input.summary, `${field}.evidence.summary`),
    location: sanitizeOptionalText(input.location, `${field}.evidence.location`),
    sanitized: true,
  };
}

function sanitizeRequiredText(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${field} debe ser un string no vacio.`);
  }
  return sanitizeText(value, field);
}

function sanitizeOptionalText(value: unknown, field: string): string | null {
  if (value == null) return null;
  return sanitizeRequiredText(value, field);
}

function sanitizeText(value: string, field: string): string {
  const sanitized = value
    .replace(/("?(?:password|token|secret|api[_-]?key|cookie|authorization|dsn)"?\s*:\s*")[^"]*(")/gi, '$1[redacted]$2')
    .replace(/(password|token|secret|api[_-]?key)\s*[:=]\s*[^\s]+/gi, '$1=[redacted]')
    .replace(/(authorization|cookie|set-cookie)\s*[:=]\s*[^\s]+/gi, '$1=[redacted]')
    .replace(/bearer(?:\s+|-)\S+/gi, 'Bearer [redacted]')
    .replace(/(https?|postgres(?:ql)?|mysql):\/\/([^\s/:]+):([^@\s]+)@/gi, '$1://[redacted]@')
    .replace(/(postgres(?:ql)?(?:\+[^:]+)?:\/\/)[^\s]+/gi, '$1[redacted]')
    .replace(/([?&](?:token|password|secret|api[_-]?key|dsn|cookie)=)[^&\s]*/gi, '$1[redacted]')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, 512);
  if (sanitized.length === 0) {
    throw new Error(`${field} no puede quedar vacio tras sanitizar.`);
  }
  return sanitized;
}

function isHostAccessExecutionMode(value: unknown): value is HostAccessExecutionMode {
  return value === 'normal' || value === 'degraded';
}

function isHostAccessStatus(value: unknown): value is HostAccessStatus {
  return typeof value === 'string' && HOST_ACCESS_STATUSES.includes(value as HostAccessStatus);
}

function isHostAccessCause(value: unknown): value is HostAccessCause {
  return typeof value === 'string' && HOST_ACCESS_CAUSES.includes(value as HostAccessCause);
}

function isEvidenceOutcome(value: unknown): value is HostAccessEvidenceOutcome {
  return value === 'pass' || value === 'fail' || value === 'not_checked';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const keys = Object.keys(value).sort();
  return keys.length === expected.length && keys.every((key, index) => key === [...expected].sort()[index]);
}