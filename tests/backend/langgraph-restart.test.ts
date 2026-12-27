import assert from "node:assert/strict";
import { Command } from "@langchain/langgraph";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { GraphState, Project, Requirement } from "@sdd-v4/domain";
import { initializeProject } from "../../SDD_v4/flujo_SDD/adapters/git-adapter.js";
import { SqliteStore } from "../../SDD_v4/packages/backend/src/infrastructure/sqlite-store.js";
import { buildWorkflowGraph } from "../../SDD_v4/flujo_SDD/grafo/workflow-graph.js";
import { initialGraphState } from "../../SDD_v4/flujo_SDD/index.js";
import { AgentRuntime } from "../../SDD_v4/agent_session/index.js";

test("LangGraph resumes an interrupted calculator flow after SQLite restart", async () => {
  const directory = await mkdtemp(join(tmpdir(), "sdd-v4-graph-"));
  const projectRoot = join(directory, "project");
  const databasePath = join(directory, "state.sqlite");
  await initializeProject(projectRoot, true);

  let store = new SqliteStore(databasePath);
  const project: Project = {
    id: "project-restart",
    name: "Restart Calc",
    workspaceRoot: projectRoot,
    repoRoot: projectRoot,
    createdAt: new Date().toISOString(),
    mcpProjectId: "mcp-project",
    mcpStatus: "active",
    mcpVersion: 1,
  };
  const requirement: Requirement = {
    id: "req-restart-calc",
    projectId: project.id,
    title: "calculadora",
    text: "CREAR CALCULADORA CIENTIFICA",
    status: "validated",
    stage: "bootstrap",
    validatedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    worktreePath: null,
    branch: null,
    attempt: 0,
    summary: "Pendiente.",
    checks: [],
    specMarkdown: "",
    taskPlanMarkdown: "",
    diff: "",
    mcpTrace: {
      projectId: "mcp-project",
      changeId: "mcp-change",
      requirementId: "mcp-requirement",
      specificationId: null,
      taskPlanId: null,
      requirementStatus: "draft",
      requirementApprovalEventId: null,
      specificationStatus: null,
      taskPlanStatus: null,
    },
  };
  store.saveProject(project);
  store.saveRequirement(requirement);
  const { LocalMcpTraceability } = await import("../../SDD_v4/flujo_SDD/adapters/in-memory-traceability.js");
  const runtime = new AgentRuntime(store, true);
  const launch = runtime.launch.bind(runtime);
  runtime.launch = async input => {
    if (input.phase === "planning") throw new Error("interrupted planning");
    return launch(input);
  };
  let graph = buildWorkflowGraph(store, new LocalMcpTraceability(), runtime);
  const config = { configurable: { thread_id: requirement.id } };

  await graph.invoke(initialGraphState(
    requirement.id,
    projectRoot,
    requirement.text,
    project.name,
    project.id,
    requirement.mcpTrace,
  ), config);
  assert.deepEqual((await graph.getState(config)).next, ["specification_approval"]);
  await assert.rejects(
    graph.invoke(new Command({ resume: { approved: true } }), config),
    /interrupted planning/,
  );
  assert.deepEqual((await graph.getState(config)).next, ["create_task_plan"]);
  assert.equal(store.getRequirement(requirement.id)?.stage, "create_task_plan");
  store.database.close();
  store = new SqliteStore(databasePath);
  graph = buildWorkflowGraph(store, new LocalMcpTraceability(), new AgentRuntime(store, true));
  await graph.invoke(null, config);
  assert.equal(store.listAgentSessions(requirement.id).filter(s => s.phase === "requirements").length, 1);
  assert.equal(store.events(requirement.id).filter(e => e.stage === "parse_spec").length, 1);
  let paused = await graph.getState(config);
  assert.deepEqual(paused.next, ["task_plan_approval"]);
  await graph.invoke(new Command({ resume: { approved: true } }), config);
  paused = await graph.getState(config);
  assert.equal((paused.values as GraphState).stage, "human_approval");
  assert.equal((paused.values as GraphState).attempt, 1);
  assert.deepEqual(paused.next, ["human_approval"]);
  const interruptId = paused.tasks[0]?.interrupts[0]?.id;
  assert.ok(interruptId);
  store.database.close();

  store = new SqliteStore(databasePath);
  graph = buildWorkflowGraph(store, new LocalMcpTraceability(), new AgentRuntime(store, true));
  const restored = await graph.getState(config);
  assert.equal(restored.tasks[0]?.interrupts[0]?.id, interruptId);
  assert.equal((restored.values as GraphState).attempt, 1);

  await graph.invoke(new Command({ resume: { approved: true } }), config);
  const completed = await graph.getState(config);
  assert.equal((completed.values as GraphState).terminalStatus, "completed");
  assert.equal((completed.values as GraphState).attempt, 1);
  assert.equal(store.listAgentSessions(requirement.id).filter(session => session.phase === "execution").length, 5);
  assert.equal(store.listAgentSessions(requirement.id).filter(session => session.phase === "testing").length, 5);
  assert.deepEqual(completed.next, []);
  store.database.close();
  await rm(directory, { recursive: true, force: true });
});
