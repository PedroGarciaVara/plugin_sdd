import { existsSync, realpathSync, lstatSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { PermissionRequest, PermissionRequestResult } from '@github/copilot-sdk';

function canonical(path: string): string {
  const absolute = resolve(path);
  if (existsSync(absolute)) return realpathSync(absolute);
  const parent = dirname(absolute);
  if (parent === absolute) return absolute;
  return join(canonical(parent), basename(absolute));
}

function withinRoots(path: string, roots: readonly string[]): boolean {
  if (!path || !roots.length) return false;
  const target = canonical(isAbsolute(path) ? path : join(roots[0], path));
  return roots.some((root) => {
    const part = relative(canonical(root), target);
    return part === '' || part !== '..' && !part.startsWith(`..${sep}`) && !isAbsolute(part);
  });
}

/** Ordinary agent operations are pre-authorized only inside the session scope. */
export function decideSddPermission(request: PermissionRequest, workspaceRoots: readonly string[]): PermissionRequestResult {
  const reject = (feedback: string): PermissionRequestResult => ({ kind: 'reject', feedback });
  if (request.managedApprovalRequired) return reject('La política administrada exige una decisión externa al harness SDD.');
  if ('requestSandboxBypass' in request && request.requestSandboxBypass) {
    return reject('El harness SDD no permite ejecutar fuera del sandbox.');
  }
  switch (request.kind) {
    case 'read':
      return withinRoots(request.path, workspaceRoots)
        ? { kind: 'approve-once' } : reject('La lectura está fuera del workspace SDD.');
    case 'write':
      return withinRoots(request.fileName, workspaceRoots)
        ? { kind: 'approve-once' } : reject('La escritura está fuera del workspace SDD.');
    case 'mcp':
      return request.serverName === 'mcp-sdd' || request.readOnly === true
        ? { kind: 'approve-once' } : reject('Esta herramienta MCP no está autorizada para escritura.');
    case 'shell':
      return reject('Shell no está aislado de forma verificable en esta sesión SDD.');
    default:
      return reject('El tipo de operación no está autorizado por el harness SDD.');
  }
}

/** Workers may read context, but writes are confined to host-scoped task outputs. */
export function decideScheduledTaskPermission(request: PermissionRequest, workspaceRoots: readonly string[],
  workspace: string, outputPaths: readonly string[]): PermissionRequestResult {
  if (request.kind !== 'write') return decideSddPermission(request, workspaceRoots);
  const fileName = resolve(workspace, request.fileName);
  const base = decideSddPermission({ ...request, fileName }, [workspace]);
  if (base.kind === 'reject') return base;
  let current = workspace;
  for (const part of relative(workspace, fileName).split(sep)) {
    current = join(current, part);
    try { if (lstatSync(current).isSymbolicLink()) return { kind: 'reject', feedback: 'Las salidas de la tarea no admiten symlinks.' }; }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') break; return { kind: 'reject' }; }
  }
  return decideSddPermission({ ...request, fileName },
    outputPaths.map(path => resolve(workspace, path)));
}
