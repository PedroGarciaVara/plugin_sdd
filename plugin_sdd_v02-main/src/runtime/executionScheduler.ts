import { randomUUID } from 'node:crypto';
import { workspaceManifest } from './workspaceSnapshot';
import { IsolatedCheckBroker, type IsolatedCheckDefinition } from './isolatedCheckBroker';
import type { IsolatedCheckReceipt } from './isolatedCheckBroker';
import { checksForTask } from './executionConfiguration';
import type { VerifiedPlaywrightHtmlRuntime } from './playwrightHtmlRunner';

export interface ExecutionState {
  run_id: string;
  status: 'running' | 'blocked' | 'completed';
  reason?: string;
  fence: number;
  active_task_id?: string;
  task?: { task_id: string; current_version: number; [key: string]: unknown };
}
export type ExecutionBridge = (action: string, data: Record<string, unknown>) => Promise<ExecutionState>;

/** The host owns iteration, reservation renewal, checks and task closure. */
export async function runExecutionScheduler(options: {
  bridge: ExecutionBridge;
  workspace: string;
  configurationDigest: string;
  receiptDirectory: string;
  checks: IsolatedCheckDefinition[];
  playwrightHtmlRuntime?: VerifiedPlaywrightHtmlRuntime;
  snapshotPaths?: string[];
  retryPending?: boolean;
  finalTasks?: Record<string, unknown>[];
  validateReceipt?: (receipt: IsolatedCheckReceipt) => void;
  execute: (task: NonNullable<ExecutionState['task']>, signal: AbortSignal) => Promise<void>;
  signal?: AbortSignal;
  onState?: (state: ExecutionState) => void;
}): Promise<ExecutionState> {
  if (!options.checks.length) throw new Error('El scheduler requiere checks configurados por el host.');
  const owner = randomUUID();
  const broker = new IsolatedCheckBroker(options.workspace, options.receiptDirectory, options.checks,
    options.snapshotPaths, options.playwrightHtmlRuntime);
  if (options.retryPending) await options.bridge('execution_retry_pending', {
    workspace: options.workspace, configuration_digest: options.configurationDigest,
    snapshot_paths: options.snapshotPaths ?? [],
  });
  let state = await options.bridge('execution_start', {
    workspace: options.workspace, configuration_digest: options.configurationDigest,
    snapshot_paths: options.snapshotPaths ?? [],
  });
  const finalChecks = async (completed: ExecutionState): Promise<ExecutionState> => {
    if (completed.status !== 'completed' || !options.finalTasks?.length) return completed;
    await options.bridge('execution_begin_final_checks', {});
    try {
      const receipts = [];
      for (const task of options.finalTasks) {
        if (['rejected', 'skipped'].includes(String(task.status))) continue;
        for (const check of checksForTask(options.checks, task, 'final')) {
          const receipt = await broker.run(check.id, String(task.task_id), options.signal);
          options.validateReceipt?.(receipt);
          if (receipt.outcome !== 'passed') throw new Error(`Final check ${check.id}: ${receipt.outcome}`);
          receipts.push({ ...receipt, configurationDigest: options.configurationDigest });
        }
      }
      return await options.bridge('execution_final_checks', { receipts });
    } catch (error) {
      await options.bridge('execution_fail_final_checks', { reason: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  };
  if (state.status !== 'running') { state = await finalChecks(state); options.onState?.(state); return state; }
  // An interrupted process leaves its reservation durable. Acquire never replays it.
  for (let iteration = 0; iteration < 1000; iteration++) {
    if (options.signal?.aborted) throw new Error('Ejecución cancelada.');
    state = await options.bridge('execution_acquire', { owner });
    options.onState?.(state);
    if (state.status !== 'running' || !state.task) {
      state = await finalChecks(state); options.onState?.(state); return state;
    }
    const task = state.task;
    const fence = state.fence;
    const abort = new AbortController();
    const cancel = () => abort.abort();
    options.signal?.addEventListener('abort', cancel, { once: true });
    if (options.signal?.aborted) cancel();
    let renewalError: unknown;
    let taskVersion = task.current_version;
    const failedReceipts: Record<string, unknown>[] = [];
    let renewal: Promise<unknown> = Promise.resolve();
    const timer = setInterval(() => {
      renewal = renewal.then(() => options.bridge('execution_renew', { owner, fence }))
        .catch(error => { renewalError = error; abort.abort(); });
    }, 30000);
    try {
      const taskChecks = checksForTask(options.checks, task);
      await options.execute(task, abort.signal);
      if (abort.signal.aborted) throw new Error('Ejecución cancelada o reserva perdida.');
      const submitted = await options.bridge('execution_submitted', { owner, fence, task_version: taskVersion });
      if (!submitted.task) throw new Error('El host no confirmó la tarea pendiente de validación.');
      taskVersion = submitted.task.current_version;
      options.onState?.(submitted);
      const receipts = [];
      for (const check of taskChecks) {
        const receipt = await broker.run(check.id, task.task_id, abort.signal);
        options.validateReceipt?.(receipt);
        if (receipt.outcome !== 'passed') {
          if (receipt.outcome === 'failed' && receipt.exitCode !== null && receipt.exitCode !== 0) {
            failedReceipts.push({ ...receipt, configurationDigest: options.configurationDigest });
          }
          throw new Error(`Check ${check.id}: ${receipt.outcome}`);
        }
        receipts.push({ ...receipt, configurationDigest: options.configurationDigest });
      }
      const digest = (await workspaceManifest(options.workspace, undefined, options.snapshotPaths)).digest;
      if (receipts.some(receipt => receipt.workspaceSnapshotSha256 !== digest)) throw new Error('Cambió el workspace entre checks; no se cierra la tarea.');
      if (abort.signal.aborted || renewalError) throw new Error('Reserva perdida antes del cierre.');
      await renewal;
      const finished = await options.bridge('execution_finish', { owner, fence, task_version: taskVersion, receipts });
      options.onState?.(finished);
    } catch (error) {
      await renewal;
      // A lost reservation rejects this operation; it stays blocked for reconciliation.
      const stopped = await options.bridge('execution_stop', { owner, fence,
        reason: error instanceof Error ? error.message : String(error), failed_receipts: failedReceipts }).catch(() => undefined);
      if (stopped) options.onState?.(stopped);
      throw error;
    } finally {
      clearInterval(timer);
      options.signal?.removeEventListener('abort', cancel);
    }
  }
  throw new Error('Límite de 1000 tareas alcanzado; reanuda el scheduler para continuar.');
}
