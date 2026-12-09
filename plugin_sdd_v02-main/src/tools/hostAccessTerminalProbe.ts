import { spawn } from 'node:child_process';
import { accessSync, constants, existsSync, statSync } from 'node:fs';
import { delimiter, join } from 'node:path';

import {
  isWindowsPathWithinRoot,
  type HostAccessCause,
  type HostAccessRootReference,
} from './hostAccessAuditContract';

export const HOST_ACCESS_TERMINAL_PROBES = ['plugin_compile', 'mcp_list_tools'] as const;
export type HostAccessTerminalProbe = (typeof HOST_ACCESS_TERMINAL_PROBES)[number];
export type HostAccessTerminalFailureCause = Extract<HostAccessCause, 'terminal' | 'process' | 'root' | 'permission'>;
export type HostAccessTerminalProbeStatus = 'passed' | 'blocked' | 'failed' | 'timed_out';

export interface HostAccessTerminalProbeInput {
  readonly probe: HostAccessTerminalProbe;
  readonly cwd: string;
  readonly authorizedRoots: readonly HostAccessRootReference[];
  readonly timeoutMs?: number;
  readonly runner?: HostAccessTerminalRunner;
}

export interface HostAccessProcessRequest {
  readonly executable: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly timeoutMs: number;
  readonly env: NodeJS.ProcessEnv;
}

export interface HostAccessProcessResult {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
  readonly error?: string;
  readonly errorCode?: string;
}

export type HostAccessTerminalRunner = (
  request: HostAccessProcessRequest,
) => Promise<HostAccessProcessResult>;

export interface HostAccessTerminalProbeResult {
  readonly probe: HostAccessTerminalProbe;
  readonly ok: boolean;
  readonly status: HostAccessTerminalProbeStatus;
  readonly exitCode: number | null;
  readonly durationMs: number;
  readonly diagnostic: string | null;
  readonly cause: HostAccessTerminalFailureCause | null;
  readonly rootId: string | null;
}

interface ProbeInvocation {
  readonly executable: string;
  readonly args: readonly string[];
}

const DEFAULT_TIMEOUT_MS = 30_000;

export async function probeHostAccessTerminal(
  input: HostAccessTerminalProbeInput,
): Promise<HostAccessTerminalProbeResult> {
  const startedAt = Date.now();
  const invocation = getProbeInvocation(input.probe);
  if (invocation === null) {
    return buildBlockedResult(input.probe, startedAt, 'terminal', 'Probe de terminal no autorizado.', null);
  }

  const root = findAuthorizedRoot(input.cwd, input.authorizedRoots);
  if (root === null) {
    return buildBlockedResult(input.probe, startedAt, 'root', 'El cwd no esta dentro de un root autorizado.', null);
  }
  if (!existsSync(input.cwd) || !isDirectory(input.cwd)) {
    return buildBlockedResult(input.probe, startedAt, 'root', 'El root autorizado no esta disponible.', root.id);
  }
  if (!hasDirectoryAccess(input.cwd)) {
    return buildBlockedResult(input.probe, startedAt, 'permission', 'El root autorizado no es accesible.', root.id);
  }

  const timeoutMs = normalizeTimeout(input.timeoutMs);
  const runner = input.runner ?? runControlledProcess;
  let processResult: HostAccessProcessResult;
  try {
    processResult = await runner({
      executable: invocation.executable,
      args: invocation.args,
      cwd: input.cwd,
      timeoutMs,
      env: buildProbeEnvironment(input.cwd, input.probe),
    });
  } catch (error) {
    const diagnostic = sanitizeTerminalDiagnostic(error instanceof Error ? error.message : String(error));
    return buildResult(input.probe, false, 'failed', null, Date.now() - startedAt, diagnostic, 'process', root.id);
  }

  const durationMs = Math.max(0, Date.now() - startedAt);
  if (processResult.timedOut) {
    return buildResult(
      input.probe,
      false,
      'timed_out',
      processResult.exitCode,
      durationMs,
      sanitizeTerminalDiagnostic(processResult.error ?? processResult.stderr) ?? 'El proceso excedio el timeout.',
      'process',
      root.id,
    );
  }

  if (processResult.error || processResult.exitCode === null || processResult.exitCode !== 0) {
    const cause: HostAccessTerminalFailureCause = processResult.errorCode === 'ENOENT'
      ? 'terminal'
      : 'process';
    return buildResult(
      input.probe,
      false,
      'failed',
      processResult.exitCode,
      durationMs,
      sanitizeTerminalDiagnostic(processResult.error ?? processResult.stderr) ?? 'El proceso termino con error.',
      cause,
      root.id,
    );
  }

  return buildResult(input.probe, true, 'passed', 0, durationMs, null, null, root.id);
}

function getProbeInvocation(probe: HostAccessTerminalProbe): ProbeInvocation | null {
  switch (probe) {
    case 'plugin_compile':
      return {
        executable: process.platform === 'win32' ? 'npm.cmd' : 'npm',
        args: ['run', 'compile'],
      };
    case 'mcp_list_tools':
      return {
        executable: 'python',
        args: ['-m', 'mcp_sdd.server', '--list-tools'],
      };
    default:
      return null;
  }
}

function findAuthorizedRoot(
  cwd: string,
  authorizedRoots: readonly HostAccessRootReference[],
): HostAccessRootReference | null {
  if (typeof cwd !== 'string' || cwd.trim().length === 0) return null;
  return authorizedRoots.find((root) =>
    typeof root?.id === 'string'
      && root.id.trim().length > 0
      && typeof root.path === 'string'
      && isWindowsPathWithinRoot(cwd, root.path)) ?? null;
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function hasDirectoryAccess(path: string): boolean {
  try {
    accessSync(path, constants.R_OK | constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function normalizeTimeout(timeoutMs: number | undefined): number {
  return Number.isInteger(timeoutMs) && (timeoutMs as number) > 0
    ? timeoutMs as number
    : DEFAULT_TIMEOUT_MS;
}

function buildProbeEnvironment(cwd: string, probe: HostAccessTerminalProbe): NodeJS.ProcessEnv {
  const environment = { ...process.env };
  if (probe !== 'mcp_list_tools') return environment;
  const sourcePath = join(cwd, 'src');
  environment.PYTHONPATH = environment.PYTHONPATH
    ? `${sourcePath}${delimiter}${environment.PYTHONPATH}`
    : sourcePath;
  return environment;
}

async function runControlledProcess(request: HostAccessProcessRequest): Promise<HostAccessProcessResult> {
  return await new Promise<HostAccessProcessResult>((resolve) => {
    const child = spawn(request.executable, request.args, {
      cwd: request.cwd,
      env: request.env,
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;

    const settle = (result: HostAccessProcessResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutHandle);
      resolve(result);
    };
    const timeoutHandle = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, request.timeoutMs);

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => { stdout += chunk; });
    child.stderr.on('data', (chunk: string) => { stderr += chunk; });
    child.on('error', (error: NodeJS.ErrnoException) => settle({
      exitCode: null,
      stdout,
      stderr,
      timedOut,
      error: error.message,
      errorCode: error.code,
    }));
    child.on('close', (code) => settle({ exitCode: code, stdout, stderr, timedOut }));
  });
}

function buildBlockedResult(
  probe: HostAccessTerminalProbe,
  startedAt: number,
  cause: HostAccessTerminalFailureCause,
  diagnostic: string,
  rootId: string | null,
): HostAccessTerminalProbeResult {
  return buildResult(probe, false, 'blocked', null, Date.now() - startedAt, diagnostic, cause, rootId);
}

function buildResult(
  probe: HostAccessTerminalProbe,
  ok: boolean,
  status: HostAccessTerminalProbeStatus,
  exitCode: number | null,
  durationMs: number,
  diagnostic: string | null,
  cause: HostAccessTerminalFailureCause | null,
  rootId: string | null,
): HostAccessTerminalProbeResult {
  return {
    probe,
    ok,
    status,
    exitCode,
    durationMs: Math.max(0, Math.trunc(durationMs)),
    diagnostic: diagnostic === null ? null : sanitizeTerminalDiagnostic(diagnostic),
    cause,
    rootId,
  };
}

function sanitizeTerminalDiagnostic(value: string): string | null {
  const sanitized = value
    .replace(/"?(?:password|token|secret|api[_-]?key|cookie|authorization|dsn|settings|configuration)"?\s*[:=]\s*(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\{[^{}]*\}|\[[^\]]*\]|[^\s,;]+)/gi, '')
    .replace(/\b(?:password|token|secret|api[_-]?key|cookie|authorization|dsn|settings|configuration)\b/gi, '')
    .replace(/bearer(?:\s+|-)[a-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
    .replace(/(https?|postgres(?:ql)?|mysql):\/\/([^\s/:]+):([^@\s]+)@/gi, '$1://[redacted]@')
    .replace(/(postgres(?:ql)?(?:\+[^:]+)?:\/\/)[^\s]+/gi, '$1[redacted]')
    .replace(/([?&](?:token|password|secret|api[_-]?key|dsn|cookie)=)[^&\s]*/gi, '$1[redacted]')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, 512);
  return sanitized.length === 0 ? null : sanitized;
}
