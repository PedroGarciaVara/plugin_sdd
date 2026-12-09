import { createHash, randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync, mkdirSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative } from 'node:path';
import { defineTool } from '@github/copilot-sdk';
import { freezeWorkspace, workspaceManifest, normalizeSnapshotPaths } from './workspaceSnapshot';
import { verifyPlaywrightHtmlRuntime, playwrightHtmlRunnerArgs, type VerifiedPlaywrightHtmlRuntime } from './playwrightHtmlRunner';

export interface IsolatedCheckDefinition {
  id: string;
  argv: string[];
  timeoutMs: number;
  taskKeys?: string[];
  executionStage?: 'task' | 'final';
  runner?: 'playwright_html';
}

export interface IsolatedCheckReceipt {
  schema: 1;
  runId: string;
  checkId: string;
  taskId: string;
  workspace: string;
  commandSha256: string;
  workspaceSnapshotSha256: string;
  snapshotPaths?: string[];
  startedAt: string;
  finishedAt: string;
  outcome: 'passed' | 'failed' | 'timeout' | 'cancelled' | 'broker_error';
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  brokerError?: string;
  outputTruncated: boolean;
  stdoutSha256: string;
  stderrSha256: string;
}

const BWRAP = '/usr/bin/bwrap';
const MAX_OUTPUT_BYTES = 16 * 1024;
const MAX_TIMEOUT_MS = 120_000;
const CHECK_ID = /^[a-z][a-z0-9_-]{0,63}$/;
const TASK_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function validateCheckDefinitions(
  input: unknown, playwrightRuntime?: VerifiedPlaywrightHtmlRuntime,
): IsolatedCheckDefinition[] {
  if (!Array.isArray(input) || input.length > 20) throw new Error('Configura hasta 20 checks aislados.');
  const seen = new Set<string>();
  return input.map((value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Definición de check inválida.');
    const check = value as Partial<IsolatedCheckDefinition>;
    if (typeof check.id !== 'string' || !CHECK_ID.test(check.id) || seen.has(check.id)) {
      throw new Error('ID de check inválido o duplicado.');
    }
    if (!Array.isArray(check.argv) || check.argv.length < 1 || check.argv.length > 32
      || check.argv.some((arg) => typeof arg !== 'string' || arg.length > (check.runner === 'playwright_html' ? 16384 : 4096) || arg.includes('\0'))) {
      throw new Error(`Argumentos de check inválidos: ${check.id}`);
    }
    if (check.runner === undefined) {
      if (!/^\/(?:usr\/bin|bin)\/[A-Za-z0-9._+-]+$/.test(check.argv[0])) {
        throw new Error(`Argumentos de check inválidos: ${check.id}`);
      }
    } else if (check.runner !== 'playwright_html' || !playwrightRuntime
      || JSON.stringify(check.argv) !== JSON.stringify(playwrightHtmlRunnerArgs(
        check.argv[3], JSON.parse(check.argv[4] ?? 'null'),
      ))) {
      throw new Error(`Runner aislado desconocido o no fijado por el host: ${check.id}`);
    }
    if (!Number.isInteger(check.timeoutMs) || check.timeoutMs! < 1 || check.timeoutMs! > MAX_TIMEOUT_MS) {
      throw new Error(`Timeout de check inválido: ${check.id}`);
    }
    if (check.executionStage !== undefined && !['task', 'final'].includes(check.executionStage)) {
      throw new Error(`Fase de check inválida: ${check.id}`);
    }
    seen.add(check.id);
    if (check.taskKeys !== undefined && (!Array.isArray(check.taskKeys) || !check.taskKeys.length
      || check.taskKeys.some(key => typeof key !== 'string' || !key.trim() || key.length > 256))) {
      throw new Error(`Selector de tareas inválido: ${check.id}`);
    }
    return { id: check.id, argv: [...check.argv], timeoutMs: check.timeoutMs!,
      ...(check.taskKeys ? { taskKeys: [...new Set(check.taskKeys)] } : {}),
      ...(check.executionStage ? { executionStage: check.executionStage } : {}),
      ...(check.runner ? { runner: check.runner } : {}) };
  });
}

function sandboxArgs(
  workspace: string, check: IsolatedCheckDefinition, playwrightRuntime?: VerifiedPlaywrightHtmlRuntime,
): string[] {
  if (check.runner === 'playwright_html') {
    if (!playwrightRuntime) throw new Error('Runtime Playwright HTML no configurado.');
    const systemPaths = ['/lib', '/lib64', '/usr/lib', '/usr/share/fonts', '/etc/fonts']
      .filter(existsSync);
    const args = [
      '--unshare-all', '--unshare-user', '--disable-userns', '--cap-drop', 'ALL',
      '--new-session', '--die-with-parent', '--clearenv',
      '--setenv', 'PATH', '/runtime:/usr/bin:/bin',
      '--setenv', 'NODE_PATH', '/runtime/node_modules',
      '--setenv', 'HOME', '/home/sdd', '--setenv', 'TMPDIR', '/tmp',
      '--setenv', 'LANG', 'C.UTF-8', '--setenv', 'PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD', '1',
      ...systemPaths.flatMap(path => ['--ro-bind', path, path]),
      ...(existsSync('/etc/ld.so.cache') ? ['--ro-bind', '/etc/ld.so.cache', '/etc/ld.so.cache'] : []),
      '--proc', '/proc', '--dev', '/dev', '--size', '67108864', '--tmpfs', '/tmp',
      '--dir', '/home', '--dir', '/home/sdd', '--dir', '/runtime',
      '--dir', '/runtime/node_modules',
      '--dir', '/runtime/node_modules/playwright',
      '--dir', '/runtime/node_modules/playwright-core',
      '--ro-bind', playwrightRuntime.nodePath, '/runtime/node',
      '--ro-bind', playwrightRuntime.playwrightPath, '/runtime/node_modules/playwright',
      '--ro-bind', playwrightRuntime.playwrightCorePath, '/runtime/node_modules/playwright-core',
      '--ro-bind', dirname(playwrightRuntime.chromiumPath), '/runtime/browser',
      '--dir', '/workspace', '--ro-bind', workspace, '/workspace',
      '--chdir', '/workspace', ...check.argv,
    ];
    return args;
  }
  if (check.runner !== undefined) throw new Error('Runner aislado desconocido.');
  const paths = ['/usr', '/bin', '/lib', '/lib64'].filter(existsSync);
  return [
    '--unshare-all', '--unshare-user', '--disable-userns', '--cap-drop', 'ALL',
    '--new-session', '--die-with-parent', '--clearenv',
    '--setenv', 'PATH', '/usr/bin:/bin', '--setenv', 'HOME', '/tmp',
    '--setenv', 'TMPDIR', '/tmp', '--setenv', 'LANG', 'C.UTF-8',
    ...paths.flatMap((path) => ['--ro-bind', path, path]),
    '--proc', '/proc', '--dev', '/dev', '--size', '67108864', '--tmpfs', '/tmp',
    '--dir', '/workspace', '--ro-bind', workspace, '/workspace',
    '--chdir', '/workspace', ...check.argv,
  ];
}

function assertBubblewrapCapability(): void {
  if (process.platform !== 'linux' || !existsSync(BWRAP)) throw new Error('Bubblewrap no está disponible en este host.');
  const probe = spawnSync(BWRAP, [
    '--unshare-all', '--unshare-user', '--disable-userns', '--cap-drop', 'ALL',
    '--new-session', '--die-with-parent', '--clearenv',
    ...['/usr', '/bin', '/lib', '/lib64'].filter(existsSync).flatMap(path => ['--ro-bind', path, path]), '/usr/bin/true',
  ], { env: {}, stdio: 'ignore', timeout: 5000 });
  if (probe.error || probe.status !== 0) throw new Error('Bubblewrap no puede crear el perfil aislado requerido por el host.');
}

/** The model selects only a host-configured check ID; no command or mount comes from tool input. */
export class IsolatedCheckBroker {
  private running = false;
  private readonly checks: readonly IsolatedCheckDefinition[];

  constructor(
    private readonly workspace: string,
    private readonly receiptDirectory: string,
    checks: readonly IsolatedCheckDefinition[],
    private readonly snapshotPaths: readonly string[] = [],
    private readonly playwrightRuntime?: VerifiedPlaywrightHtmlRuntime,
  ) {
    assertBubblewrapCapability();
    if (!existsSync(workspace) || !statSync(workspace).isDirectory()) throw new Error('Workspace inexistente.');
    this.workspace = realpathSync(workspace);
    this.snapshotPaths = normalizeSnapshotPaths([...snapshotPaths]);
    mkdirSync(this.receiptDirectory, { recursive: true, mode: 0o700 });
    const receiptRelative = relative(this.workspace, realpathSync(this.receiptDirectory));
    if (!receiptRelative.startsWith('..') && !isAbsolute(receiptRelative)) {
      throw new Error('Los recibos de checks deben guardarse fuera del workspace.');
    }
    this.checks = validateCheckDefinitions(checks, playwrightRuntime);
  }

  public async run(checkId: string, taskId: string, signal?: AbortSignal): Promise<IsolatedCheckReceipt> {
    if (!CHECK_ID.test(checkId) || !TASK_ID.test(taskId)) throw new Error('ID de check o tarea inválido.');
    const check = this.checks.find((item) => item.id === checkId);
    if (!check) throw new Error(`Check no configurado: ${checkId}`);
    if (this.running) throw new Error('Ya hay un check aislado en ejecución.');
    if (signal?.aborted) throw new Error('Check cancelado antes de ejecutarse.');
    this.running = true;
    const runId = randomUUID();
    const startedAt = new Date().toISOString();
    let stdout: Buffer = Buffer.alloc(0);
    let stderr: Buffer = Buffer.alloc(0);
    const stdoutDigest = createHash('sha256');
    const stderrDigest = createHash('sha256');
    let outputTruncated = false;
    let timedOut = false;
    let cancelled = false;
    let brokerError: string | undefined;
    let exitCode: number | null = null;
    let exitSignal: NodeJS.Signals | null = null;
    let snapshot: Awaited<ReturnType<typeof freezeWorkspace>> | undefined;
    try {
      if (check.runner === 'playwright_html') await verifyPlaywrightHtmlRuntime(this.playwrightRuntime);
      snapshot = await freezeWorkspace(this.workspace, this.receiptDirectory, this.snapshotPaths);
      const child = spawn(BWRAP, sandboxArgs(snapshot.path, check, this.playwrightRuntime), {
        cwd: this.workspace,
        detached: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {},
      });
      const stop = () => {
        if (child.pid) {
          try { process.kill(-child.pid, 'SIGKILL'); } catch { /* process already exited */ }
        }
      };
      const abort = () => { cancelled = true; stop(); };
      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) abort();
      const timer = setTimeout(() => { timedOut = true; stop(); }, check.timeoutMs);
      const append = (previous: Buffer, chunk: Buffer): Buffer => {
        if (previous.length + chunk.length > MAX_OUTPUT_BYTES) outputTruncated = true;
        return Buffer.concat([previous, chunk.subarray(0, Math.max(0, MAX_OUTPUT_BYTES - previous.length))]);
      };
      child.stdout.on('data', (chunk: Buffer) => { stdoutDigest.update(chunk); stdout = append(stdout, chunk); });
      child.stderr.on('data', (chunk: Buffer) => { stderrDigest.update(chunk); stderr = append(stderr, chunk); });
      try {
        [exitCode, exitSignal] = await new Promise<[number | null, NodeJS.Signals | null]>((resolve, reject) => {
          child.once('error', reject);
          child.once('close', (code, childSignal) => resolve([code, childSignal]));
        });
      } catch (error) {
        brokerError = error instanceof Error ? error.message : String(error);
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
      }
      const receipt: IsolatedCheckReceipt = {
        schema: 1, runId, checkId, taskId, workspace: this.workspace,
        commandSha256: sha256(JSON.stringify(check)), startedAt,
        finishedAt: new Date().toISOString(),
        workspaceSnapshotSha256: snapshot.digest,
        ...(this.snapshotPaths.length ? { snapshotPaths: [...this.snapshotPaths] } : {}),
        outcome: (check.runner === 'playwright_html' && !(await verifyPlaywrightHtmlRuntime(this.playwrightRuntime).then(() => true, () => false))) ? 'broker_error' : (await workspaceManifest(this.workspace, undefined, this.snapshotPaths)).digest !== snapshot.digest ? 'broker_error' : cancelled ? 'cancelled' : timedOut ? 'timeout' : brokerError ? 'broker_error'
          : exitCode === 0 ? 'passed' : 'failed',
        exitCode, signal: exitSignal,
        stdout: stdout.toString('utf8'),
        stderr: stderr.toString('utf8'),
        ...(brokerError ? { brokerError } : {}),
        outputTruncated,
        stdoutSha256: stdoutDigest.digest('hex'),
        stderrSha256: stderrDigest.digest('hex'),
      };
      await writeFile(join(this.receiptDirectory, `${runId}.json`), JSON.stringify(receipt, null, 2), { flag: 'wx', mode: 0o600 });
      return receipt;
    } finally {
      try { await snapshot?.dispose(); }
      finally { this.running = false; }
    }
  }

  public async get(runId: string): Promise<IsolatedCheckReceipt> {
    if (!/^[a-f0-9-]{36}$/.test(runId)) throw new Error('ID de ejecución inválido.');
    const receipt = JSON.parse(await readFile(join(this.receiptDirectory, `${basename(runId)}.json`), 'utf8')) as IsolatedCheckReceipt;
    if (receipt.runId !== runId || receipt.schema !== 1) throw new Error('Recibo de check inválido.');
    return receipt;
  }
}

export function defineIsolatedCheckTool(broker: IsolatedCheckBroker, checks: readonly IsolatedCheckDefinition[]) {
  return defineTool<{ check_id: string; task_id: string }>('sdd_execute_check', {
    description: `Ejecuta un check de solo lectura en Bubblewrap sin red ni credenciales del host. IDs disponibles: ${checks.map((item) => item.id).join(', ')}. Devuelve un recibo observado; no sustituye la validación final humana.`,
    parameters: {
      type: 'object',
      properties: {
        check_id: { type: 'string', enum: checks.map((item) => item.id) },
        task_id: { type: 'string', minLength: 1, maxLength: 128 },
      },
      required: ['check_id', 'task_id'],
      additionalProperties: false,
    },
    skipPermission: true,
    defer: 'never',
    handler: ({ check_id, task_id }, invocation) => broker.run(check_id, task_id, invocation.signal),
  });
}
