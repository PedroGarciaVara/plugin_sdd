import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { AgentRuntime } from "../../SDD_v4/agent_session/index.js";
import { executeAgentSession, recordCompletedAgentSession } from "../../SDD_v4/agent_session/runtimes/session-lifecycle.js";
import { SqliteStore } from "../../SDD_v4/packages/backend/src/infrastructure/sqlite-store.js";

test("agent sessions cannot target the main project tree", async () => {
  const root = await mkdtemp(join(tmpdir(), "sdd-v4-agent-scope-"));
  const store = new SqliteStore(join(root, "state.sqlite"));
  const runtime = new AgentRuntime(store, true);
  await assert.rejects(
    runtime.launch({
      projectId: "project",
      requirementId: "requirement",
      phase: "execution",
      workingDirectory: root,
      prompt: "No debe ejecutarse fuera de un worktree.",
    }),
    /worktree SDD/,
  );
  assert.equal(store.listAgentSessions().length, 0);
  store.database.close();
  await rm(root, { recursive: true, force: true });
});

test("agent session is persisted and failed when workspace preparation cannot start", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "sdd-v4-agent-prepare-failure-"));
  const store = new SqliteStore(join(root, "state.sqlite"));
  t.after(async () => {
    store.database.close();
    await rm(root, { recursive: true, force: true });
  });
  const worktree = join(root, ".sdd-worktrees", "project");
  await mkdir(worktree, { recursive: true });
  await writeFile(join(worktree, ".sdd-agent"), "blocks directory creation");
  const runtime = new AgentRuntime(store, true);

  await assert.rejects(runtime.launch({
    projectId: "project",
    requirementId: "requirement",
    phase: "execution",
    workingDirectory: worktree,
    prompt: "Preparar sesión.",
  }));

  const [session] = store.listAgentSessions("requirement");
  assert.ok(session);
  assert.equal(session.status, "error");
  assert.ok(session.finishedAt);
  assert.equal(session.agentName, "execute-agent");
});

test("external runtime sessions use the shared agent persistence and outcome lifecycle", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "sdd-v4-agent-external-session-"));
  const store = new SqliteStore(join(root, "state.sqlite"));
  t.after(async () => {
    store.database.close();
    await rm(root, { recursive: true, force: true });
  });
  let outcomeId = "";
  const finishedAt = new Date().toISOString();
  const session = {
    id: "python-refinement-session",
    runtime: "copilot" as const,
    requirementId: "requirement",
    projectId: "project",
    agentId: "sdd-execute",
    agentName: "execute-agent",
    phase: "execution" as const,
    status: "completed" as const,
    model: "test-model",
    workingDirectory: "/tmp/.sdd-worktrees/project",
    prompt: "Task objective",
    output: "review passed",
    startedAt: finishedAt,
    updatedAt: finishedAt,
    finishedAt,
    taskId: "task-1",
    taskKey: "TASK-1",
    taskTitle: "Refinement task",
  };

  recordCompletedAgentSession(store, session, (saved) => { outcomeId = saved.id; });

  assert.equal(store.getAgentSession(session.id)?.status, "completed");
  assert.equal(outcomeId, session.id);
  assert.ok(store.listAudit().some((event) => event.event_type === "agent.session.completed"));

  const failedSession = { ...session, id: "failed-session", status: "preparing" as const, finishedAt: null };
  await assert.rejects(executeAgentSession(store, failedSession, async () => {
    throw new Error("token=private-value postgres://user:password@localhost/db");
  }));
  const failed = store.getAgentSession(failedSession.id)!;
  assert.equal(failed.status, "error");
  assert.match(failed.output, /token=\[redacted\]/);
  assert.doesNotMatch(failed.output, /private-value|postgres|localhost/);
});
