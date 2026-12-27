import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { AgentRuntime } from "../../SDD_v4/agent_session/index.js";
import { enrichDraft } from "../../SDD_v4/flujo_SDD/application/enrich-draft.js";
import type { Increment } from "../../SDD_v4/flujo_SDD/adapters/increment-store.js";
import { SqliteStore } from "../../SDD_v4/packages/backend/src/infrastructure/sqlite-store.js";

test("enrichDraft launches a requirements fixture in a temporary worktree and separates criteria", async () => {
  const directory = await mkdtemp(join(tmpdir(), "sdd-v4-enrich-draft-test-"));
  const store = new SqliteStore(join(directory, "state.sqlite"));
  const runtime = new AgentRuntime(store, true);
  const item: Increment = {
    id: "inc-123",
    projectId: "project-123",
    parentId: "parent-1",
    source: "manual",
    title: "Calculadora científica",
    text: "Crear una calculadora local",
    criteria: "- CUANDO existe un resultado válido, EL SISTEMA DEBERÁ mostrarlo.",
    revision: 1,
    status: "draft",
    requirementId: null,
    updatedAt: new Date().toISOString(),
  };

  try {
    const result = await enrichDraft(runtime, item, "El padre requiere operación autónoma.");

    assert.ok(result.text.length <= 12_000);
    assert.ok(result.criteria.length <= 4_000);
    assert.match(result.criteria, /CUANDO existe un resultado válido/);
    assert.doesNotMatch(result.text, /^## Criterios de aceptación$/m);
    assert.match(result.criteria, /CUANDO/);
    assert.match(result.criteria, /Calculadora|operación|resultado/i);

    const sessions = store.listAgentSessions();
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0]?.requirementId, "draft-inc-123");
    assert.equal(sessions[0]?.projectId, "project-123");
    assert.equal(sessions[0]?.phase, "requirements");
    assert.equal(sessions[0]?.workingDirectory?.includes("/.sdd-worktrees/draft"), true);
  } finally {
    store.database.close();
    await rm(directory, { recursive: true, force: true });
  }
});
