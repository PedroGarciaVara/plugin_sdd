import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { RuntimeConnection } from '@github/copilot-sdk';

export function detectLinuxLibc(): 'glibc' | 'musl' {
  // Electron's process.report can omit glibcVersionRuntime on glibc hosts.
  // Probe the OS rather than treating that omission as evidence of musl.
  try {
    const version = execFileSync('/usr/bin/getconf', ['GNU_LIBC_VERSION'], {
      encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
    if (/^glibc\s+\d/.test(version)) return 'glibc';
  } catch { /* Check the native loader on musl systems. */ }
  const machine = process.arch === 'x64' ? 'x86_64' : process.arch === 'arm64' ? 'aarch64' : process.arch;
  if (existsSync(`/lib/ld-musl-${machine}.so.1`)) return 'musl';
  throw new Error('No se pudo determinar la libc del host para el runtime Copilot.');
}

export function bundledRuntimePath(extensionPath: string, arch: string, libc: 'glibc' | 'musl'): string {
  const platform = `${libc === 'musl' ? 'linuxmusl' : 'linux'}-${arch}`;
  const executable = join(extensionPath, 'node_modules', '@github', `copilot-sdk-${platform}`,
    'prebuilds', platform, 'copilot-runtime');
  if (!existsSync(executable)) throw new Error(`Falta el runtime empaquetado para ${platform}.`);
  return executable;
}

export function bundledCopilotConnection(extensionPath: string) {
  return process.platform === 'linux'
    ? RuntimeConnection.forStdio({ path: bundledRuntimePath(extensionPath, process.arch, detectLinuxLibc()) })
    : undefined;
}
