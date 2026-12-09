import { isAbsolute, resolve } from 'node:path';
import { lstat, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { validateCheckDefinitions, type IsolatedCheckDefinition } from './isolatedCheckBroker';
import { normalizeSnapshotPaths } from './workspaceSnapshot';

export interface ProjectExecutionConfiguration {
  projectName: string;
  workspace: string;
  snapshotPaths: string[];
  checks: IsolatedCheckDefinition[];
}

export function validateExecutionProjects(input: unknown): ProjectExecutionConfiguration[] {
  if (!Array.isArray(input) || input.length > 50) throw new Error('Configuración de ejecución por proyecto inválida.');
  const names = new Set<string>();
  return input.map(value => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Proyecto de ejecución inválido.');
    const row = value as ProjectExecutionConfiguration;
    if (typeof row.projectName !== 'string' || !row.projectName.trim() || names.has(row.projectName)
      || typeof row.workspace !== 'string' || !isAbsolute(row.workspace)) throw new Error('Proyecto duplicado o workspace no absoluto.');
    names.add(row.projectName);
    return { projectName: row.projectName, workspace: resolve(row.workspace),
      snapshotPaths: normalizeSnapshotPaths(row.snapshotPaths), checks: validateCheckDefinitions(row.checks) };
  });
}

export function selectExecutionConfiguration(projects: ProjectExecutionConfiguration[], projectName: string,
  workspace: string, fallback: IsolatedCheckDefinition[]): { checks: IsolatedCheckDefinition[]; snapshotPaths: string[] } {
  const project = projects.find(row => row.projectName === projectName);
  if (project && resolve(project.workspace) !== resolve(workspace)) throw new Error('El workspace no coincide con la configuración de ejecución del proyecto.');
  const result = project ?? { checks: fallback, snapshotPaths: [] };
  if (!result.checks.length) throw new Error(`Configura los checks de ${projectName} en «pluginSddV02.harness.executionProjects» (ajustes de usuario) antes de ejecutar.`);
  return result;
}

export function checksForTask(checks: IsolatedCheckDefinition[], task: Record<string, unknown>, phase: 'task' | 'final' = 'task'): IsolatedCheckDefinition[] {
  const selected = checks.filter(check => (phase === 'final' || check.executionStage !== 'final')
    && (!check.taskKeys || check.taskKeys.includes(String(task.task_key))));
  if (!selected.length) throw new Error(`No hay checks configurados para la tarea ${String(task.task_key)}.`);
  return selected;
}

export function taskOutputPaths(task: Record<string, unknown>, snapshotPaths: string[]): string[] {
  if (!snapshotPaths.length) return [];
  if (!Array.isArray(task.expected_outputs) || !task.expected_outputs.length) throw new Error('La tarea no tiene rutas de salida verificables.');
  return task.expected_outputs.map(output => {
    const path = output && typeof output === 'object' ? (output as { path?: unknown }).path : undefined;
    if (typeof path !== 'string' || normalizeSnapshotPaths([path]).length !== 1
      || !snapshotPaths.some(scope => path === scope || path.startsWith(scope + '/'))) {
      throw new Error('Una salida de la tarea queda fuera del snapshot configurado por el host.');
    }
    return path;
  });
}

/** Prepare only parent directories; implementation file bytes belong to the worker. */
export async function prepareTaskOutputDirectories(workspace: string, outputs: string[]): Promise<void> {
  for (const output of outputs) {
    normalizeSnapshotPaths([output]);
    let current = workspace;
    const parts = output.split('/');
    for (let i = 0; i < parts.length; i++) {
      current = join(current, parts[i]);
      const stat = await lstat(current).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return undefined;
        throw error;
      });
      if (stat?.isSymbolicLink()) throw new Error('Las salidas no admiten symlinks.');
      if (i < parts.length - 1) {
        if (stat && !stat.isDirectory()) throw new Error('Un directorio de salida es un archivo.');
        if (!stat) await mkdir(current);
      }
    }
  }
}
