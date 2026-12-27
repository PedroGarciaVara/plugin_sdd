import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { AgentProfile, AgentSession, Project } from "@sdd-v4/domain";
import { SqliteStore } from "../../SDD_v4/packages/backend/src/infrastructure/sqlite-store.js";

test("SQLite persists and reloads an idempotent project", async () => {
  const directory = await mkdtemp(join(tmpdir(), "sdd-v4-store-"));
  const file = join(directory, "state.sqlite");
  const store = new SqliteStore(file);
  const project: Project = {
    id: "project-test",
    name: "Prueba",
    workspaceRoot: directory,
    repoRoot: directory,
    createdAt: new Date().toISOString(),
    mcpProjectId: "mcp-project",
    mcpStatus: "active",
    mcpVersion: 1,
  };
  store.saveProject(project);
  store.database.close();

  const reloaded = new SqliteStore(file);
  assert.deepEqual(reloaded.getProject(project.id), project);
  assert.equal(reloaded.findProject(project.name, directory)?.id, project.id);
  reloaded.database.close();
  await rm(directory, { recursive: true, force: true });
});

test("SQLite WAL lets session writes proceed while another connection reads", async () => {
  const directory = await mkdtemp(join(tmpdir(), "sdd-v4-store-wal-"));
  const file = join(directory, "state.sqlite");
  const store = new SqliteStore(file);
  const reader = new DatabaseSync(file);
  const project: Project = {
    id: "project-wal",
    name: "Antes",
    workspaceRoot: directory,
    repoRoot: directory,
    createdAt: new Date().toISOString(),
    mcpProjectId: "mcp-project",
    mcpStatus: "active",
    mcpVersion: 1,
  };
  try {
    assert.equal(store.database.prepare("PRAGMA journal_mode").get()?.journal_mode, "wal");
    assert.equal(store.database.prepare("PRAGMA busy_timeout").get()?.timeout, 5000);
    store.saveProject(project);
    reader.exec("BEGIN");
    reader.prepare("SELECT payload FROM projects WHERE id = ?").get(project.id);
    store.saveProject({ ...project, name: "Después" });
    assert.equal(store.getProject(project.id)?.name, "Después");
    reader.exec("ROLLBACK");
  } finally {
    reader.close();
    store.database.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test("SQLite workflow locks serialize shared connections and release by owner token", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "sdd-v4-workflow-lock-"));
  const file = join(directory, "state.sqlite");
  const first = new SqliteStore(file);
  const second = new SqliteStore(file);
  t.after(async () => {
    first.database.close();
    second.database.close();
    await rm(directory, { recursive: true, force: true });
  });

  assert.equal(first.acquireWorkflowRunLock("thread-1", "owner-a"), true);
  assert.equal(second.acquireWorkflowRunLock("thread-1", "owner-b"), false);
  second.releaseWorkflowRunLock("thread-1", "owner-b");
  assert.equal(second.acquireWorkflowRunLock("thread-1", "owner-b"), false);
  first.releaseWorkflowRunLock("thread-1", "owner-a");
  assert.equal(second.acquireWorkflowRunLock("thread-1", "owner-b"), true);
  second.releaseWorkflowRunLock("thread-1", "owner-b");
  first.database.prepare(`INSERT INTO workflow_run_locks
    (thread_id, owner_pid, process_token, owner_token, acquired_at) VALUES (?, ?, ?, ?, ?)`)
    .run("orphaned-thread", 2_147_483_647, "dead-process-token", "dead-owner", new Date().toISOString());
  assert.equal(second.acquireWorkflowRunLock("orphaned-thread", "owner-c"), true);
  second.releaseWorkflowRunLock("orphaned-thread", "owner-c");
});

test("SQLite transaction rolls back every write when the operation fails", () => {
  const store = new SqliteStore(":memory:");
  try {
    assert.throws(() => store.transaction(() => {
      store.saveProject({
        id: "rolled-back-project",
        name: "Rollback",
        workspaceRoot: "/tmp/rollback",
        repoRoot: "/tmp/rollback",
        createdAt: new Date().toISOString(),
        mcpProjectId: "mcp-project",
        mcpStatus: "active",
        mcpVersion: 1,
      });
      throw new Error("force rollback");
    }), /force rollback/);
    assert.equal(store.getProject("rolled-back-project"), undefined);
  } finally {
    store.database.close();
  }
});

test("agent persistence owns profiles, sessions and embedded traces behind the SQLite facade", () => {
  const store = new SqliteStore(":memory:");
  const profile: AgentProfile = {
    id: "profile-test",
    name: "test-agent",
    phase: "testing",
    description: "Perfil de prueba",
    model: "auto",
    instructions: "Ejecuta pruebas.",
    enabled: true,
  };
  const session: AgentSession = {
    id: "session-test",
    projectId: "project-agent",
    requirementId: "requirement-agent",
    agentId: profile.id,
    agentName: profile.name,
    phase: profile.phase,
    status: "completed",
    model: "auto",
    runtime: "fixture",
    workingDirectory: null,
    prompt: "",
    output: "",
    startedAt: "2026-12-24T00:00:00.000Z",
    updatedAt: "2026-12-24T00:00:00.000Z",
    finishedAt: "2026-12-24T00:01:00.000Z",
    taskId: null,
    taskKey: null,
    taskTitle: null,
    toolTrace: [{ id: "call-1", name: "read", result: "ok" }],
    toolTraceTruncated: false,
  };
  try {
    assert.equal(store.agents.profiles.save(profile), profile);
    assert.equal(store.agents.sessions.save(session), session);
    assert.deepEqual(store.agents.profiles.list().filter((item) => item.id === profile.id), [profile]);
    assert.deepEqual(store.agents.sessions.list(session.requirementId), [session]);
    assert.deepEqual(store.agents.sessions.get(session.id)?.toolTrace, session.toolTrace);

    assert.deepEqual(store.listAgentProfiles().filter((item) => item.id === profile.id), [profile]);
    assert.deepEqual(store.listAgentSessions(session.requirementId), [session]);
    assert.deepEqual(store.getAgentSession(session.id), session);
  } finally {
    store.database.close();
  }
});
