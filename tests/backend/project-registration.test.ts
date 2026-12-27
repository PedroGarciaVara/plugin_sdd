import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import type { Project } from "@sdd-v4/domain";
import { ProjectRegistrationError, registerProject } from "../../SDD_v4/project_configuration/project-registration.js";

const exec = promisify(execFile);

class MemoryProjectStore {
  constructor(private projects: Project[] = []) {}

  listProjects(): Project[] {
    return [...this.projects];
  }

  saveProject(project: Project): void {
    const index = this.projects.findIndex((item) => item.id === project.id);
    if (index >= 0) this.projects[index] = project;
    else this.projects.push(project);
  }
}

test("mode=new creates repository only for empty or missing workspace and is idempotent", async () => {
  const directory = await mkdtemp(join(tmpdir(), "sdd-v4-project-registration-"));
  const workspaceRoot = join(directory, "new-project");
  const store = new MemoryProjectStore();
  const pending = new Map<string, Promise<Awaited<ReturnType<typeof registerProject>>>>();
  let mcpCalls = 0;
  const mcp = {
    async registerProject() {
      mcpCalls += 1;
      return { projectId: "mcp-1", status: "active", version: 1 };
    },
  };
  const created = await registerProject(
    { name: "Proyecto Nuevo", workspaceRoot, body: { initializeGit: true } },
    { store, mcp, pendingProjectCreations: pending },
  );
  assert.equal(created.idempotent, false);
  await exec("git", ["rev-parse", "--verify", "HEAD"], { cwd: workspaceRoot });
  const repeated = await registerProject(
    { name: "Proyecto Nuevo", workspaceRoot, body: { initializeGit: true } },
    { store, mcp, pendingProjectCreations: pending },
  );
  assert.equal(repeated.idempotent, true);
  assert.equal(mcpCalls, 1);
  await rm(directory, { recursive: true, force: true });
});

test("mode=new rejects non-empty workspace", async () => {
  const directory = await mkdtemp(join(tmpdir(), "sdd-v4-project-registration-"));
  await writeFile(join(directory, "already.txt"), "occupied");
  const store = new MemoryProjectStore();
  await assert.rejects(
    registerProject(
      { name: "Proyecto", workspaceRoot: directory, body: { mode: "new" } },
      {
        store,
        mcp: { registerProject: async () => ({ projectId: "mcp-1", status: "active", version: 1 }) },
        pendingProjectCreations: new Map(),
      },
    ),
    (error: unknown) =>
      error instanceof ProjectRegistrationError && error.code === "WORKSPACE_NOT_EMPTY",
  );
  await rm(directory, { recursive: true, force: true });
});

test("legacy initializeGit=false maps to mode=existing", async () => {
  const directory = await mkdtemp(join(tmpdir(), "sdd-v4-project-registration-"));
  const missing = join(directory, "missing");
  await assert.rejects(
    registerProject(
      { name: "Proyecto Legacy", workspaceRoot: missing, body: { initializeGit: false } },
      {
        store: new MemoryProjectStore(),
        mcp: { registerProject: async () => ({ projectId: "mcp-1", status: "active", version: 1 }) },
        pendingProjectCreations: new Map(),
      },
    ),
    (error: unknown) =>
      error instanceof ProjectRegistrationError && error.code === "WORKSPACE_NOT_FOUND",
  );
  await rm(directory, { recursive: true, force: true });
});

test("mode=existing requires git root with HEAD and does not modify repository", async () => {
  const directory = await mkdtemp(join(tmpdir(), "sdd-v4-project-registration-"));
  await exec("git", ["init", "-q"], { cwd: directory });
  await writeFile(join(directory, "tracked.txt"), "value");
  await exec("git", ["add", "tracked.txt"], { cwd: directory });
  await exec("git", ["-c", "user.name=SDD Local", "-c", "user.email=sdd@localhost", "commit", "-q", "-m", "init"], { cwd: directory });
  const before = (await exec("git", ["rev-parse", "HEAD"], { cwd: directory })).stdout.trim();

  const store = new MemoryProjectStore();
  const result = await registerProject(
    { name: "Proyecto Existente", workspaceRoot: directory, body: { mode: "existing" } },
    {
      store,
      mcp: { registerProject: async () => ({ projectId: "mcp-2", status: "active", version: 1 }) },
      pendingProjectCreations: new Map(),
    },
  );

  const after = (await exec("git", ["rev-parse", "HEAD"], { cwd: directory })).stdout.trim();
  assert.equal(result.idempotent, false);
  assert.equal(before, after);
  await assert.rejects(readFile(join(directory, "README.md"), "utf8"));
  await rm(directory, { recursive: true, force: true });
});

test("registration rejects archived project entries from store.listProjects()", async () => {
  const directory = await mkdtemp(join(tmpdir(), "sdd-v4-project-registration-"));
  await exec("git", ["init", "-q"], { cwd: directory });
  await writeFile(join(directory, "tracked.txt"), "value");
  await exec("git", ["add", "tracked.txt"], { cwd: directory });
  await exec("git", ["-c", "user.name=SDD Local", "-c", "user.email=sdd@localhost", "commit", "-q", "-m", "init"], { cwd: directory });
  const store = new MemoryProjectStore([{
    id: "project-archived",
    name: "Proyecto Archivado",
    workspaceRoot: directory,
    repoRoot: directory,
    createdAt: new Date().toISOString(),
    mcpProjectId: "mcp-archived",
    mcpStatus: "archived",
    mcpVersion: 3,
  }]);

  await assert.rejects(
    registerProject(
      { name: "Proyecto Archivado", workspaceRoot: directory, body: { mode: "existing" } },
      {
        store,
        mcp: { registerProject: async () => ({ projectId: "mcp-2", status: "active", version: 1 }) },
        pendingProjectCreations: new Map(),
      },
    ),
    (error: unknown) => error instanceof ProjectRegistrationError && error.code === "PROJECT_ARCHIVED",
  );
  await rm(directory, { recursive: true, force: true });
});

test("MCP failures keep project recoverable and a retry can complete registration", async () => {
  const directory = await mkdtemp(join(tmpdir(), "sdd-v4-project-registration-"));
  const workspaceRoot = join(directory, "recoverable-project");
  await mkdir(workspaceRoot, { recursive: true });
  const store = new MemoryProjectStore();
  const pending = new Map<string, Promise<Awaited<ReturnType<typeof registerProject>>>>();
  let fail = true;
  const mcp = {
    async registerProject() {
      if (fail) throw new Error("MCP offline");
      return { projectId: "mcp-recovered", status: "active", version: 2 };
    },
  };
  await assert.rejects(
    registerProject(
      { name: "Proyecto Recuperable", workspaceRoot, body: { mode: "new" } },
      { store, mcp, pendingProjectCreations: pending },
    ),
  );
  const staged = store.listProjects().at(0);
  assert.ok(staged);
  assert.equal(staged?.mcpStatus, "pending");
  assert.equal(staged?.mcpProjectId, "");

  fail = false;
  const recovered = await registerProject(
    { name: "Proyecto Recuperable", workspaceRoot, body: { mode: "new" } },
    { store, mcp, pendingProjectCreations: pending },
  );
  assert.equal(recovered.idempotent, true);
  assert.equal(recovered.project.mcpProjectId, "mcp-recovered");
  await rm(directory, { recursive: true, force: true });
});

test("registration is race-safe by real path and name", async () => {
  const directory = await mkdtemp(join(tmpdir(), "sdd-v4-project-registration-"));
  const store = new MemoryProjectStore();
  const pending = new Map<string, Promise<Awaited<ReturnType<typeof registerProject>>>>();
  let calls = 0;
  let release: (() => void) | null = null;
  const gate = new Promise<void>((resolveGate) => { release = resolveGate; });
  const mcp = {
    async registerProject() {
      calls += 1;
      await gate;
      return { projectId: "mcp-race", status: "active", version: 1 };
    },
  };
  const p1 = registerProject(
    { name: "Proyecto Carrera", workspaceRoot: directory, body: { mode: "new" } },
    { store, mcp, pendingProjectCreations: pending },
  );
  const p2 = registerProject(
    { name: "Proyecto Carrera", workspaceRoot: directory, body: { mode: "new" } },
    { store, mcp, pendingProjectCreations: pending },
  );
  release?.();
  const [a, b] = await Promise.all([p1, p2]);
  assert.equal(calls, 1);
  assert.equal(a.project.id, b.project.id);
  await rm(directory, { recursive: true, force: true });
});
