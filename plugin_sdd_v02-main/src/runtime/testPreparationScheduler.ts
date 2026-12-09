import { randomUUID } from 'node:crypto';
import type { IsolatedCheckDefinition } from './isolatedCheckBroker';
import { IsolatedCheckBroker } from './isolatedCheckBroker';
import { initialTestResult, preparedTestCheck, type PreparedArtifact } from './preparedTestRunner';
import { TestArtifactAuthor } from './testArtifactAuthor';
import { normalizeSnapshotPaths } from './workspaceSnapshot';

export interface CatalogTest {
  test_id: string; test_revision_id: string; digest: string;
  definition: { mode: string; execution_stage?: string; procedure: string[]; [key: string]: unknown };
}
export interface PreparationState {
  preparation_id: string; task_id: string; generation: number; status: string;
  owner: string; lease_until?: string; revisions: { test_revision_id: string }[]; artifact_directory: string;
}
export interface PreparedTask {
  task_id: string; task_key: string; status: string; expected_outputs: { path: string }[];
}
export type PreparationBridge = <T>(action: string, data: Record<string, unknown>) => Promise<T>;

/** No implementation lease is held while the dedicated author creates tests. */
export async function prepareTaskTests(options: {
  bridge: PreparationBridge; workspace: string; configurationDigest: string; receiptDirectory: string;
  tasks: PreparedTask[]; catalog: { tasks: { task_id: string; tests: CatalogTest[] }[] };
  author: (task: PreparedTask, tests: CatalogTest[], writer: TestArtifactAuthor, signal: AbortSignal) => Promise<string>;
  signal?: AbortSignal;
  reconcileExpired?: boolean;
  onState?: (task: PreparedTask, state: string) => void;
}): Promise<{ checks: IsolatedCheckDefinition[]; snapshotPaths: string[]; artifacts: PreparedArtifact[] }> {
  const checks: IsolatedCheckDefinition[] = [], artifacts: PreparedArtifact[] = [];
  const scopes = new Set<string>();
  for (const task of options.tasks) {
    if (['rejected', 'skipped'].includes(task.status)) continue;
    if (options.signal?.aborted) throw new Error('Preparación cancelada.');
    const tests = options.catalog.tasks.find(row => row.task_id === task.task_id)?.tests;
    if (!tests?.length) throw new Error(`TEST_CATALOG_MISSING: ${task.task_key}`);
    if (tests.some(test => test.definition.mode !== 'script')) {
      throw new Error('TEST_RUNNER_MODE_NOT_AVAILABLE: revisión por agente requiere su runner específico.');
    }
    const related = tests.flatMap(test => {
      if (test.definition.execution_stage !== 'final') return [];
      const ids = test.definition.additional_task_ids;
      if (!Array.isArray(ids) || !ids.length) throw new Error('FINAL_TEST_TASK_SCOPE_MISSING');
      return ids.map(id => {
        const other = options.tasks.find(row => row.task_id === id);
        if (!other || ['rejected', 'skipped'].includes(other.status)) throw new Error('FINAL_TEST_TASK_SCOPE_UNAVAILABLE');
        return other;
      });
    });
    const stage = (revision: string): 'task' | 'final' =>
      tests.find(test => test.test_revision_id === revision)?.definition.execution_stage === 'final' ? 'final' : 'task';
    const owner = randomUUID();
    const base = { task_id: task.task_id, workspace: options.workspace, configuration_digest: options.configurationDigest };
    let state: PreparationState;
    if (task.status === 'done') {
      // Do not reopen validated tasks or silently reauthor their tests.
      state = await options.bridge('test_preparation_status', base);
      if (state.status !== 'prepared') throw new Error('VALIDATED_TASK_TESTS_OBSOLETE');
    } else {
      if (options.reconcileExpired) {
        const previous = await options.bridge<PreparationState>('test_preparation_status', base);
        if (['generating', 'obsolete'].includes(previous.status)) {
          // The backend clock, not the editor clock, decides whether it expired.
          await options.bridge('test_preparation_reconcile', { task_id: task.task_id, generation: previous.generation });
        }
      }
      state = await options.bridge('test_preparation_acquire', { ...base, owner });
    }
    scopes.add(state.artifact_directory);
    for (const output of [...task.expected_outputs, ...related.flatMap(row => row.expected_outputs)]) scopes.add(output.path);
    const mapped = tests.map(test => ({ test_revision_id: test.test_revision_id,
      path: `${state.artifact_directory}/test_${test.test_revision_id.replaceAll('-', '')}.py`, sha256: '' }));
    if (state.status !== 'prepared') {
      const abort = new AbortController();
      const cancel = () => abort.abort();
      options.signal?.addEventListener('abort', cancel, { once: true });
      if (options.signal?.aborted) cancel();
      let renewal: Promise<unknown> = Promise.resolve();
      let renewalError: unknown;
      const ownership = { task_id: task.task_id, owner, generation: state.generation };
      const timer = setInterval(() => {
        renewal = renewal.then(() => options.bridge('test_preparation_renew', ownership)).catch(error => {
          renewalError = error; abort.abort();
        });
      }, 30000);
      try {
        options.onState?.(task, 'authoring');
        const writer = new TestArtifactAuthor(options.workspace, task.task_id, state.generation,
          tests.map(test => test.test_revision_id));
        const authorSessionId = await options.author({ ...task, related_outputs: related.map(row => ({ task_id: row.task_id, expected_outputs: row.expected_outputs })) } as PreparedTask, tests, writer, abort.signal);
        if (typeof authorSessionId !== 'string' || !/^[a-f0-9-]{36}$/.test(authorSessionId)) {
          throw new Error('Falta la sesión real de autoría verificada por el host.');
        }
        if (abort.signal.aborted || renewalError) throw new Error('Reserva de preparación perdida.');
        const written = writer.artifacts();
        const initial = [];
        options.onState?.(task, 'initial_check');
        const ownScopes = normalizeSnapshotPaths([state.artifact_directory, ...[task, ...related].flatMap(row => row.expected_outputs.map(output => output.path))]);
        const broker = new IsolatedCheckBroker(options.workspace, options.receiptDirectory,
          written.map(artifact => preparedTestCheck(artifact, task.task_key, stage(artifact.test_revision_id))), ownScopes);
        for (const artifact of written) {
          const receipt = await broker.run(preparedTestCheck(artifact, task.task_key, stage(artifact.test_revision_id)).id, task.task_id, abort.signal);
          initial.push(initialTestResult(artifact, receipt));
        }
        await renewal;
        if (abort.signal.aborted || renewalError) throw new Error('Reserva de preparación perdida.');
        await options.bridge('test_preparation_seal', { ...ownership, artifacts: written, initial_results: initial, author_session_id: authorSessionId });
        artifacts.push(...written);
        options.onState?.(task, 'prepared');
      } catch (error) {
        await renewal;
        await options.bridge('test_preparation_block', { ...ownership,
          reason: error instanceof Error ? error.message : String(error) }).catch(() => undefined);
        throw error;
      } finally {
        clearInterval(timer);
        options.signal?.removeEventListener('abort', cancel);
      }
    }
    if (state.status === 'prepared') artifacts.push(...mapped);
    // Reused certificates are independently checked by the backend on acquire and finish.
    checks.push(...mapped.map(artifact => preparedTestCheck(artifact, task.task_key, stage(artifact.test_revision_id))));
  }
  return { checks, snapshotPaths: normalizeSnapshotPaths([...scopes]), artifacts };
}
