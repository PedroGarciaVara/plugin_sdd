import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import type { AgentRuntimeConfiguration } from "../project_configuration/runtime/index.js";

const exec = promisify(execFile);

export type SandboxHealth = {
  enabled: boolean;
  engine: "bubblewrap" | "disabled";
  available: boolean;
  networkPolicy: "agent-managed" | "disabled";
  writableRoots: string[];
  detail: string;
};

export async function sandboxHealth(
  configuration: AgentRuntimeConfiguration,
): Promise<SandboxHealth> {
  if (!configuration.sandboxEnabled) {
    return {
      enabled: false,
      engine: "disabled",
      available: true,
      networkPolicy: "disabled",
      writableRoots: [],
      detail: "Sandbox desactivado explícitamente mediante SDD_AGENT_SANDBOX=0.",
    };
  }
  try {
    const result = await exec("bwrap", ["--version"], { timeout: 2_000 });
    return {
      enabled: true,
      engine: "bubblewrap",
      available: true,
      networkPolicy: "agent-managed",
      writableRoots: [join(configuration.processEnvironment?.home ?? homedir(), ".copilot"), "worktree-activo"],
      detail: result.stdout.trim(),
    };
  } catch (error) {
    return {
      enabled: true,
      engine: "bubblewrap",
      available: false,
      networkPolicy: "agent-managed",
      writableRoots: [],
      detail: error instanceof Error ? error.message : "bubblewrap no disponible.",
    };
  }
}

export async function prepareSandboxCatalog(
  configuration: AgentRuntimeConfiguration,
): Promise<string> {
  const root = resolve(configuration.sandboxRoot);
  await mkdir(root, { recursive: true, mode: 0o700 });
  return root;
}

export function sandboxCommand(
  configuration: AgentRuntimeConfiguration,
  worktree: string,
  command: string,
  commandArgs: string[],
  options: { readOnlyRoots?: readonly string[]; readWriteRoots?: readonly string[] } = {},
): { command: string; args: string[] } {
  if (!configuration.sandboxEnabled) return { command, args: commandArgs };
  const copilotState = join(configuration.processEnvironment?.home ?? homedir(), ".copilot");
  const gitCommonDirectory = gitCommonDirectoryForWorktree(worktree);
  return {
    command: "bwrap",
    args: [
      "--die-with-parent",
      "--new-session",
      "--unshare-all",
      "--share-net",
      "--ro-bind", "/", "/",
      "--dev", "/dev",
      "--proc", "/proc",
      "--tmpfs", "/tmp",
      ...(existsSync("/tmp/.X11-unix") ? ["--bind", "/tmp/.X11-unix", "/tmp/.X11-unix"] : []),
      ...waylandSocket(configuration),
      "--bind", worktree, worktree,
      ...[...new Set(options.readOnlyRoots ?? [])]
        .filter((root) => resolve(root) !== resolve(worktree))
        .flatMap((root) => ["--ro-bind", resolve(root), resolve(root)]),
      ...[...new Set(options.readWriteRoots ?? [])]
        .filter((root) => resolve(root) !== resolve(worktree))
        .flatMap((root) => ["--bind", resolve(root), resolve(root)]),
      ...(gitCommonDirectory && resolve(gitCommonDirectory) !== resolve(worktree)
        ? ["--bind", gitCommonDirectory, gitCommonDirectory]
        : []),
      ...(existsSync(copilotState) ? ["--bind", copilotState, copilotState] : []),
      "--chdir", worktree,
      "--",
      command,
      ...commandArgs,
    ],
  };
}

/** Git worktrees keep their shared object database outside the checked-out tree. */
export function gitCommonDirectoryForWorktree(worktree: string): string | undefined {
  const gitEntry = join(worktree, ".git");
  if (!existsSync(gitEntry)) return undefined;
  try {
    const entry = readFileSync(gitEntry, "utf8").trim();
    if (!entry.startsWith("gitdir:")) return undefined;
    const gitDirectory = resolve(worktree, entry.slice("gitdir:".length).trim());
    const commonEntry = readFileSync(join(gitDirectory, "commondir"), "utf8").trim();
    return resolve(gitDirectory, commonEntry);
  } catch {
    return undefined;
  }
}

function waylandSocket(configuration: AgentRuntimeConfiguration): string[] {
  const display = configuration.processEnvironment?.waylandDisplay;
  const runtimeDirectory = configuration.processEnvironment?.runtimeDirectory;
  if (!display || !runtimeDirectory) return [];
  const socket = resolve(runtimeDirectory, display);
  return existsSync(socket) ? ["--bind", socket, socket] : [];
}
