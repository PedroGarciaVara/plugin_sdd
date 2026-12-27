import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { factoryConfiguration } from "../../SDD_v4/project_configuration/runtime/index.js";
import { sandboxCommand } from "../../SDD_v4/agent_session/sandbox.js";

test("SDK runtime exposes only the active worktree and Copilot session state as writable", () => {
  const runtime = {
    ...factoryConfiguration().runtime,
    sandboxEnabled: true,
    sandboxRoot: "/configured/sandbox",
  };
  const launched = sandboxCommand(runtime, "/workspace/.sdd-worktrees/run-1", "copilot", ["--version"]);

  assert.equal(launched.command, "bwrap");
  assert.deepEqual(launched.args.slice(0, 6), [
    "--die-with-parent",
    "--new-session",
    "--unshare-all",
    "--share-net",
    "--ro-bind",
    "/",
  ]);
  assert.ok(launched.args.includes("--bind"));
  assert.ok(launched.args.includes("/tmp/.X11-unix"));
  const worktreeBind = launched.args.findIndex((value, index) =>
    value === "--bind" && launched.args[index + 1] === "/workspace/.sdd-worktrees/run-1",
  );
  assert.ok(worktreeBind > 0);
  assert.deepEqual(launched.args.slice(worktreeBind + 1, worktreeBind + 3), [
    "/workspace/.sdd-worktrees/run-1",
    "/workspace/.sdd-worktrees/run-1",
  ]);
  const copilotState = `${runtime.processEnvironment?.home ?? process.env.HOME}/.copilot`;
  if (existsSync(copilotState)) {
    const copilotBind = launched.args.indexOf(copilotState);
    assert.ok(copilotBind > 0);
    assert.deepEqual(launched.args.slice(copilotBind - 1, copilotBind + 2), ["--bind", copilotState, copilotState]);
  }
  assert.deepEqual(launched.args.slice(-2), ["copilot", "--version"]);
});

test("context MCP can read the active worktree while its persistent index stays outside the project", () => {
  const runtime = {
    ...factoryConfiguration().runtime,
    sandboxEnabled: true,
    sandboxRoot: "/configured/sandbox",
  };
  const launched = sandboxCommand(
    runtime,
    "/tmp/sdd-context-session",
    "copilot",
    [],
    {
      readOnlyRoots: ["/workspace/.sdd-worktrees/run-2"],
      readWriteRoots: ["/home/user/.cache/codebase-memory-mcp"],
    },
  );
  const projectMount = launched.args.findIndex((value, index) =>
    value === "--ro-bind" && launched.args[index + 1] === "/workspace/.sdd-worktrees/run-2",
  );
  const cacheMount = launched.args.findIndex((value, index) =>
    value === "--bind" && launched.args[index + 1] === "/home/user/.cache/codebase-memory-mcp",
  );
  assert.ok(projectMount > 0);
  assert.ok(cacheMount > projectMount);
  assert.deepEqual(launched.args.slice(projectMount, projectMount + 3), [
    "--ro-bind",
    "/workspace/.sdd-worktrees/run-2",
    "/workspace/.sdd-worktrees/run-2",
  ]);
});

test("the Copilot sandbox binds shared Git metadata for linked worktrees", async () => {
  const root = await mkdtemp(join(tmpdir(), "sdd-sandbox-worktree-"));
  try {
    const repository = join(root, "project");
    const worktree = join(repository, ".sdd-worktrees", "run-1");
    const gitAdmin = join(repository, ".git", "worktrees", "run-1");
    await mkdir(worktree, { recursive: true });
    await mkdir(gitAdmin, { recursive: true });
    await writeFile(join(worktree, ".git"), `gitdir: ${gitAdmin}\n`);
    await writeFile(join(gitAdmin, "commondir"), "../..\n");

    const launched = sandboxCommand({
      ...factoryConfiguration().runtime,
      sandboxEnabled: true,
    }, worktree, "copilot", []);
    const commonGitDirectory = join(repository, ".git");
    const gitMount = launched.args.findIndex((value, index) =>
      value === "--bind" && launched.args[index + 1] === commonGitDirectory,
    );

    assert.ok(gitMount > 0);
    assert.deepEqual(launched.args.slice(gitMount, gitMount + 3), [
      "--bind",
      commonGitDirectory,
      commonGitDirectory,
    ]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
