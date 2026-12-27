import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { GraphState } from "@sdd-v4/domain";
import { AgentRuntime } from "../../SDD_v4/agent_session/index.js";
import { LocalMcpTraceability } from "../../SDD_v4/flujo_SDD/adapters/in-memory-traceability.js";
import { SqliteStore } from "../../SDD_v4/packages/backend/src/infrastructure/sqlite-store.js";
import { buildWorkflowGraph } from "../../SDD_v4/flujo_SDD/grafo/workflow-graph.js";
import {
  inspectWorkflowGraph,
  WORKFLOW_GRAPH_NODES,
  WORKFLOW_GRAPH_ROUTES,
  workflowRouteKey,
  workflowRouteMap,
} from "../../SDD_v4/flujo_SDD/grafo/workflow-topology.js";

const expectedNodes = [
  "__start__",
  "bootstrap",
  "validate_runtime",
  "validate_host",
  "setup_worktree",
  "review_scope",
  "parse_spec",
  "validate_requirement",
  "specification_approval",
  "create_task_plan",
  "task_plan_approval",
  "prepare_validation_manifest",
  "implement",
  "capture_implementation",
  "testing",
  "capture_testing",
  "create_documentation",
  "verify",
  "validate_release_integrity",
  "human_approval",
  "commit",
  "terminal",
  "__end__",
] as const;

const expectedFixedEdges = [
  "__start__→bootstrap",
  "bootstrap→validate_runtime",
  "setup_worktree→review_scope",
  "review_scope→parse_spec",
  "parse_spec→validate_requirement",
  "create_task_plan→task_plan_approval",
  "prepare_validation_manifest→implement",
  "capture_implementation→testing",
  "capture_testing→create_documentation",
  "create_documentation→verify",
  "commit→terminal",
  "terminal→__end__",
] as const;

const routeCases: ReadonlyArray<{
  source: "implement" | "validate_runtime" | "validate_host" | "validate_requirement" | "specification_approval" | "task_plan_approval" | "verify" | "validate_release_integrity" | "human_approval";
  key: string;
  target: GraphState["stage"];
  state: Partial<GraphState>;
}> = [
  { source: "implement", key: "next", target: "implement", state: {executionTaskIndex:1, executionTasks: [{}, {}] as GraphState["executionTasks"]} },
  { source: "implement", key: "continue", target: "capture_implementation", state: { executionTaskIndex: 1, executionTasks: [{}] as GraphState["executionTasks"] } },
  { source: "testing", key: "next", target: "testing", state: { refinementIndex: 1, executionTasks: [{}, {}] as GraphState["executionTasks"] } },
  { source: "testing", key: "continue", target: "capture_testing", state: { executionTaskIndex: 1, executionTasks: [{}] as GraphState["executionTasks"] } },
  { source: "validate_runtime", key: "blocked", target: "terminal", state: { terminalStatus: "blocked" } },
  { source: "validate_runtime", key: "continue", target: "validate_host", state: { terminalStatus: "running" } },
  { source: "validate_host", key: "blocked", target: "terminal", state: { terminalStatus: "blocked" } },
  { source: "validate_host", key: "continue", target: "setup_worktree", state: { terminalStatus: "running" } },
  { source: "validate_requirement", key: "valid", target: "specification_approval", state: { validated: true } },
  { source: "validate_requirement", key: "invalid", target: "terminal", state: { validated: false } },
  { source: "specification_approval", key: "approved", target: "create_task_plan", state: { stage: "create_task_plan" } },
  { source: "specification_approval", key: "rejected", target: "parse_spec", state: { stage: "parse_spec" } },
  { source: "task_plan_approval", key: "approved", target: "prepare_validation_manifest", state: { stage: "prepare_validation_manifest" } },
  { source: "task_plan_approval", key: "rejected", target: "create_task_plan", state: { stage: "create_task_plan" } },
  { source: "verify", key: "retry", target: "implement", state: { stage: "implement" } },
  { source: "verify", key: "blocked", target: "terminal", state: { stage: "terminal" } },
  { source: "verify", key: "continue", target: "validate_release_integrity", state: { stage: "verify" } },
  { source: "validate_release_integrity", key: "blocked", target: "terminal", state: { terminalStatus: "blocked" } },
  { source: "validate_release_integrity", key: "continue", target: "human_approval", state: { terminalStatus: "running" } },
  { source: "human_approval", key: "approved", target: "commit", state: { stage: "commit" } },
  { source: "human_approval", key: "rejected", target: "implement", state: { stage: "human_approval" } },
];

test("compiled workflow exposes exactly 23 nodes and 33 real graph edges", async () => {
  const directory = await mkdtemp(join(tmpdir(), "sdd-v4-graph-edges-"));
  const store = new SqliteStore(join(directory, "state.sqlite"));

  try {
    const graph = buildWorkflowGraph(
      store,
      new LocalMcpTraceability(),
      new AgentRuntime(store, true),
    );
    const runtime = await graph.getGraphAsync();
    const topology = await inspectWorkflowGraph(graph);

    const runtimeNodes = Object.keys(runtime.nodes).sort();
    assert.deepEqual([...runtimeNodes], [...expectedNodes].sort());
    assert.deepEqual(
      WORKFLOW_GRAPH_NODES.map((node) => node.id).sort(),
      [...expectedNodes].sort(),
    );

    assert.deepEqual(
      topology.nodes.map((node) => node.id).sort(),
      [...expectedNodes].sort(),
    );

    const fixed = topology.edges
      .filter((edge) => !edge.conditional)
      .map((edge) => `${edge.source}→${edge.target}`)
      .sort();
    assert.deepEqual(fixed, [...expectedFixedEdges].sort());

    const conditional = topology.edges
      .filter((edge) => edge.conditional)
      .map((edge) => `${edge.source}→${edge.target}`)
      .sort();
    assert.deepEqual(
      conditional,
      [
        "implement→implement",
        "implement→capture_implementation",
        "testing→testing",
        "testing→capture_testing",
        "specification_approval→create_task_plan",
        "specification_approval→parse_spec",
        "task_plan_approval→create_task_plan",
        "task_plan_approval→prepare_validation_manifest",
        "validate_runtime→terminal",
        "validate_runtime→validate_host",
        "validate_host→terminal",
        "validate_host→setup_worktree",
        "validate_requirement→specification_approval",
        "validate_requirement→terminal",
        "verify→implement",
        "verify→terminal",
        "verify→validate_release_integrity",
        "validate_release_integrity→terminal",
        "validate_release_integrity→human_approval",
        "human_approval→commit",
        "human_approval→implement",
      ].sort(),
    );

    assert.equal(fixed.length, 12);
    assert.equal(conditional.length, 21);
    assert.equal(topology.edges.length, 33);

    const runtimeEdges = runtime.edges
      .map((edge) => `${edge.source}:${edge.target}:${edge.conditional === true}`)
      .sort();
    const declaredEdges = topology.edges
      .map((edge) => `${edge.source}:${edge.target}:${edge.conditional}`)
      .sort();
    assert.deepEqual(runtimeEdges, declaredEdges);
  } finally {
    store.database.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test("all 19 conditional routes select the explicit representative state and target", () => {
  for (const routeCase of routeCases) {
    const definition = WORKFLOW_GRAPH_ROUTES.find((candidate) => candidate.source === routeCase.source);
    assert.ok(definition, `missing route definition from ${routeCase.source}`);

    const state = routeCase.state as GraphState;
    const routeMap = workflowRouteMap(definition);

    assert.equal(
      workflowRouteKey(definition, state),
      routeCase.key,
      `${routeCase.source} should route ${routeCase.key}`,
    );
    assert.equal(
      routeMap[routeCase.key],
      routeCase.target,
      `${routeCase.source}/${routeCase.key} should target ${routeCase.target}`,
    );
  }

  assert.deepEqual(
    Object.fromEntries(
      WORKFLOW_GRAPH_ROUTES.map((definition) => [
        definition.source,
        Object.keys(workflowRouteMap(definition)).sort(),
      ]),
    ),
    {
      implement: ["continue", "next"],
      testing: ["continue", "next"],
      specification_approval: ["approved", "rejected"],
      task_plan_approval: ["approved", "rejected"],
      validate_runtime: ["blocked", "continue"],
      validate_host: ["blocked", "continue"],
      validate_requirement: ["invalid", "valid"],
      verify: ["blocked", "continue", "retry"],
      validate_release_integrity: ["blocked", "continue"],
      human_approval: ["approved", "rejected"],
    },
  );
});
