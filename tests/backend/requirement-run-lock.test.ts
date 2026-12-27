import assert from "node:assert/strict";
import Fastify from "fastify";
import test from "node:test";
import type { GraphState, Requirement } from "@sdd-v4/domain";
import { registerRequirementRoutes } from "../../SDD_v4/flujo_SDD/http/requirement-routes.js";
import type { buildWorkflowGraph } from "../../SDD_v4/flujo_SDD/grafo/workflow-graph.js";
import type { SqliteStore } from "../../SDD_v4/packages/backend/src/infrastructure/sqlite-store.js";
import type { McpTraceabilityPort } from "../../SDD_v4/flujo_SDD/ports/traceability.js";

test("approval holds the LangGraph thread lock until its background invoke settles", async (t) => {
  let releaseInvoke!: () => void;
  const invokeGate = new Promise<void>((resolve) => { releaseInvoke = resolve; });
  const completedState = makeGraphState();
  let snapshot = {
    values: { ...completedState, terminalStatus: "awaiting_approval" } as Partial<GraphState>,
    next: ["specification_approval"],
  };
  const graph = {
    async getState() { return snapshot; },
    async resumeApproval() {
      await invokeGate;
      snapshot = { values: completedState, next: [] };
    },
  } as unknown as ReturnType<typeof buildWorkflowGraph>;
  const requirement = makeRequirement();
  const heldLocks = new Map<string, string>();
  const store = {
    getRequirement: () => requirement,
    saveRequirement: () => undefined,
    saveCheckpoint: () => undefined,
    addEvent: () => undefined,
    acquireWorkflowRunLock: (threadId: string, owner: string) => {
      if (heldLocks.has(threadId)) return false;
      heldLocks.set(threadId, owner);
      return true;
    },
    releaseWorkflowRunLock: (threadId: string, owner: string) => {
      if (heldLocks.get(threadId) === owner) heldLocks.delete(threadId);
    },
  } as unknown as SqliteStore;
  const mcp = { mode: "test", hostApprovalReady: false } as unknown as McpTraceabilityPort;
  const app = Fastify({ logger: false });
  await app.register(registerRequirementRoutes, {
    checkClosure: async () => undefined,
    graph,
    mcp,
    prepareRepository: async () => undefined,
    refinementHostConfigured: false,
    store,
  });
  t.after(() => app.close());

  const approved = await app.inject({ method: "POST", url: `/api/requirements/${requirement.id}/approve` });
  assert.equal(approved.statusCode, 202);
  const rejectedWhileRunning = await app.inject({
    method: "POST",
    url: `/api/requirements/${requirement.id}/reject`,
    payload: { feedback: "Revisar" },
  });
  assert.equal(rejectedWhileRunning.statusCode, 409);
  assert.equal(rejectedWhileRunning.json().error, "GRAPH_RUN_ALREADY_ACTIVE");

  releaseInvoke();
  await new Promise<void>((resolve) => setImmediate(resolve));
  await new Promise<void>((resolve) => setImmediate(resolve));
  const rejectedAfterRun = await app.inject({
    method: "POST",
    url: `/api/requirements/${requirement.id}/reject`,
    payload: { feedback: "Revisar" },
  });
  assert.equal(rejectedAfterRun.statusCode, 409);
  assert.equal(rejectedAfterRun.json().error, "No existe una revisión activa.");
});

function makeRequirement(): Requirement {
  return {
    id: "req-lock-test",
    projectId: "project-lock-test",
    title: "Prueba de lock",
    text: "Requerimiento de prueba de concurrencia.",
    status: "validated",
    stage: "specification_approval",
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
      projectId: "p",
      changeId: "c",
      requirementId: "r",
      specificationId: "s",
      taskPlanId: null,
      requirementStatus: "approved",
      requirementApprovalEventId: "event",
      specificationStatus: "draft",
      taskPlanStatus: null,
    },
  };
}

function makeGraphState(): GraphState {
  return {
    requirementId: "req-lock-test",
    projectRoot: "/tmp/project",
    projectId: "project-lock-test",
    requirementText: "Requerimiento de prueba de concurrencia.",
    stage: "terminal",
    attempt: 0,
    maxRetries: 2,
    validated: true,
    worktreePath: null,
    branch: null,
    checks: [],
    events: [],
    approved: true,
    rejectionReason: null,
    specMarkdown: "",
    taskPlanMarkdown: "",
    diff: "",
    verificationOutput: "",
    projectName: "Proyecto de lock",
    mcpTrace: makeRequirement().mcpTrace,
    executionTasks: [],
    terminalStatus: "completed",
  };
}
