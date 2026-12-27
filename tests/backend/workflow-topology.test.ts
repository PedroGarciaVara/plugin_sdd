import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { AgentRuntime } from "../../SDD_v4/agent_session/index.js";
import { LocalMcpTraceability } from "../../SDD_v4/flujo_SDD/adapters/in-memory-traceability.js";
import { SqliteStore } from "../../SDD_v4/packages/backend/src/infrastructure/sqlite-store.js";
import { buildWorkflowGraph } from "../../SDD_v4/flujo_SDD/grafo/workflow-graph.js";
import { inspectWorkflowGraph } from "../../SDD_v4/flujo_SDD/grafo/workflow-topology.js";

test("workflow topology comes from the compiled LangGraph and exposes conditional routes", async () => {
  const directory = await mkdtemp(join(tmpdir(), "sdd-v4-topology-"));
  const store = new SqliteStore(join(directory, "state.sqlite"));
  const graph = buildWorkflowGraph(
    store,
    new LocalMcpTraceability(),
    new AgentRuntime(store, true),
  );

  const topology = await inspectWorkflowGraph(graph);

  assert.equal(topology.id, "sdd_v4");
  assert.equal(topology.nodes.length, 23);
  assert.equal(topology.edges.length, 33);
  assert.ok(topology.mermaid.includes("human_approval"));
  const preparation = topology.subgraphs?.find((item) => item.id === "agent_session_preparation");
  assert.ok(preparation);
  assert.equal(preparation.executionBoundary, "session-child");
  assert.ok(preparation.nodes.some((node) => node.id === "context_agent"));
  assert.ok(preparation.nodes.some((node) => node.id === "skill_agent"));
  assert.deepEqual(
    preparation.edges.map((edge) => `${edge.source}:${edge.target}`),
    [
      "__start__:context_agent",
      "context_agent:discover_skill_candidates",
      "discover_skill_candidates:skill_agent",
      "skill_agent:__end__",
    ],
  );
  assert.deepEqual(
    topology.edges.filter((edge) => edge.source === "verify").map((edge) => edge.target).sort(),
    ["implement", "terminal", "validate_release_integrity"],
  );
  assert.equal(
    topology.edges.find(
      (edge) => edge.source === "human_approval" && edge.target === "implement",
    )?.label,
    "rechazado con feedback",
  );
  assert.deepEqual(
    topology.edges.filter(edge => edge.source === "testing" && edge.conditional).map(edge => edge.target).sort(),
    ["capture_testing", "testing"],
  );

  store.database.close();
  await rm(directory, { recursive: true, force: true });
});
