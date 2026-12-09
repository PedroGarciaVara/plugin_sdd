import { randomUUID } from 'node:crypto';
import { win32 } from 'node:path';
import type { HostAccessRootReference } from './hostAccessAuditContract';
import { isWindowsPathWithinRoot } from './hostAccessAuditContract';

export interface HostAccessFilesystem {
  readonly readFile: (path: string) => Promise<Uint8Array>;
  readonly writeFile: (path: string, data: Uint8Array, options: { readonly flag: 'wx' }) => Promise<void>;
  readonly unlink: (path: string) => Promise<void>;
  readonly access: (path: string) => Promise<void>;
}

export interface HostAccessFilesystemProbeContext {
  readonly authorizedRoots: readonly HostAccessRootReference[];
  readonly agent: string;
  readonly session: string;
  readonly phase: string;
  readonly filesystem: HostAccessFilesystem;
}

export interface HostAccessFilesystemReadProbeInput extends HostAccessFilesystemProbeContext {
  readonly readPath: string;
}

export interface HostAccessFilesystemRollbackProbeInput extends HostAccessFilesystemProbeContext {
  readonly root: HostAccessRootReference;
}

export interface HostAccessFilesystemProbeResult {
  readonly result: 'pass' | 'fail';
  readonly path: string;
  readonly agent: string;
  readonly session: string;
  readonly phase: string;
}

export async function probeHostAccessRead(
  input: HostAccessFilesystemReadProbeInput,
): Promise<HostAccessFilesystemProbeResult> {
  const context = normalizeContext(input);
  const path = sanitizePath(input.readPath, 'readPath');
  if (!isPathAuthorized(input.readPath, input.authorizedRoots)) {
    return buildResult('fail', path, context);
  }

  try {
    await input.filesystem.readFile(input.readPath);
    return buildResult('pass', path, context);
  } catch {
    return buildResult('fail', path, context);
  }
}

export async function probeHostAccessWriteRollback(
  input: HostAccessFilesystemRollbackProbeInput,
): Promise<HostAccessFilesystemProbeResult> {
  const context = normalizeContext(input);
  const path = sanitizePath(input.root.path, 'root.path');
  if (!isAuthorizedRoot(input.root, input.authorizedRoots)) {
    return buildResult('fail', path, context);
  }

  const temporaryPath = win32.join(input.root.path, `.sdd-host-access-probe-${randomUUID()}.tmp`);
  if (!isWindowsPathWithinRoot(temporaryPath, input.root.path)) {
    return buildResult('fail', path, context);
  }

  let operationFailed = false;
  let cleanupRequired = false;
  try {
    cleanupRequired = true;
    await input.filesystem.writeFile(temporaryPath, new Uint8Array(), { flag: 'wx' });
    await input.filesystem.access(temporaryPath);
  } catch {
    operationFailed = true;
  } finally {
    if (cleanupRequired) {
      operationFailed = !(await cleanupTemporaryFile(input.filesystem, temporaryPath)) || operationFailed;
    }
  }

  return buildResult(operationFailed ? 'fail' : 'pass', path, context);
}

function normalizeContext(input: HostAccessFilesystemProbeContext): {
  readonly agent: string;
  readonly session: string;
  readonly phase: string;
} {
  assertFilesystem(input.filesystem);
  return {
    agent: sanitizeText(input.agent, 'agent'),
    session: sanitizeText(input.session, 'session'),
    phase: sanitizeText(input.phase, 'phase'),
  };
}

function isPathAuthorized(
  candidatePath: string,
  authorizedRoots: readonly HostAccessRootReference[],
): boolean {
  return typeof candidatePath === 'string'
    && authorizedRoots.some((root) => isWindowsPathWithinRoot(candidatePath, root.path));
}

function isAuthorizedRoot(
  root: HostAccessRootReference,
  authorizedRoots: readonly HostAccessRootReference[],
): boolean {
  return authorizedRoots.some((authorizedRoot) =>
    authorizedRoot.id === root.id
    && isWindowsPathWithinRoot(root.path, authorizedRoot.path)
    && isWindowsPathWithinRoot(authorizedRoot.path, root.path));
}

async function cleanupTemporaryFile(filesystem: HostAccessFilesystem, path: string): Promise<boolean> {
  try {
    await filesystem.unlink(path);
  } catch (error) {
    if (!isMissing(error)) return false;
  }

  try {
    await filesystem.access(path);
    return false;
  } catch (error) {
    return isMissing(error);
  }
}

function buildResult(
  result: 'pass' | 'fail',
  path: string,
  context: { readonly agent: string; readonly session: string; readonly phase: string },
): HostAccessFilesystemProbeResult {
  return {
    result,
    path,
    agent: context.agent,
    session: context.session,
    phase: context.phase,
  };
}

function sanitizePath(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${field} debe ser un string no vacio.`);
  }
  return sanitizeText(win32.normalize(value.trim().replaceAll('/', '\\')), field);
}

function sanitizeText(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${field} debe ser un string no vacio.`);
  }
  const sanitized = value
    .trim()
    .replace(/("?(?:password|token|secret|api[_-]?key|cookie|authorization|dsn)"?\s*[:=]\s*)([^\s,;]+)/gi, '$1[redacted]')
    .replace(/bearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/(postgres(?:ql)?|mysql):\/\/[^\s]+/gi, '$1://[redacted]')
    .replace(/[\r\n]+/g, ' ')
    .slice(0, 512);
  if (sanitized.length === 0) {
    throw new Error(`${field} no puede quedar vacio tras sanitizar.`);
  }
  return sanitized;
}

function isMissing(error: unknown): boolean {
  return typeof error === 'object'
    && error !== null
    && 'code' in error
    && error.code === 'ENOENT';
}

function assertFilesystem(value: HostAccessFilesystem): void {
  if (!value
    || typeof value.readFile !== 'function'
    || typeof value.writeFile !== 'function'
    || typeof value.unlink !== 'function'
    || typeof value.access !== 'function') {
    throw new Error('filesystem debe proporcionar readFile, writeFile, unlink y access.');
  }
}