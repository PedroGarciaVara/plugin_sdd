import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import Fastify from "fastify";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { AgentSession, Project, Requirement } from "@sdd-v4/domain";
import { RequirementWorkflowService } from "../../SDD_v4/flujo_SDD/application/requirement-workflow-service.js";
import { registerIncrementRoutes } from "../../SDD_v4/flujo_SDD/http/increment-routes.js";
import { SqliteStore } from "../../SDD_v4/packages/backend/src/infrastructure/sqlite-store.js";
import { LocalMcpTraceability } from "../../SDD_v4/flujo_SDD/adapters/in-memory-traceability.js";
import type { GraphState } from "@sdd-v4/domain";
import type { Increment } from "../../SDD_v4/flujo_SDD/ports/increments.js";
import type { SddWorkflowGraphPort, WorkflowThreadConfig, WorkflowThreadSnapshot } from "../../SDD_v4/flujo_SDD/ports/workflow-graph.js";

const trace = {
  projectId: "mcp-project", changeId: "change-child", requirementId: "mcp-child", specificationId: null,
  taskPlanId: null, requirementStatus: "draft", requirementApprovalEventId: null,
  specificationStatus: null, taskPlanStatus: null,
};

class RecordingGraph implements SddWorkflowGraphPort {
  calls: Array<{ input: GraphState | null; config: WorkflowThreadConfig }> = [];
  snapshot: WorkflowThreadSnapshot = { values: {}, next: [], tasks: [] };
  async start(input: GraphState | null, config: WorkflowThreadConfig) {
    this.calls.push({ input, config });
    const state = input ?? this.snapshot.values as GraphState;
    this.snapshot = { values: { ...state, stage: "validate_runtime", terminalStatus: "running" }, next: ["validate_runtime"], tasks: [] };
    return this.snapshot;
  }
  async resumeApproval() { return undefined; }
  async getState(): Promise<WorkflowThreadSnapshot> { return this.snapshot; }
}

function project(root: string): Project {
  return { id: "project-1", name: "Calculator", workspaceRoot: root, repoRoot: root, createdAt: "", mcpProjectId: "mcp-project", mcpStatus: "active", mcpVersion: 1 };
}
function requirement(id: string, status: Requirement["status"] = "draft"): Requirement {
  return { id, projectId: "project-1", title: "Incremento", text: "Como usuario, CUANDO uso la calculadora, EL SISTEMA DEBERÁ ofrecer tema y copiar resultado.", status, stage: "bootstrap", validatedAt: null, createdAt: "", updatedAt: "", worktreePath: null, branch: null, attempt: 0, summary: "", checks: [], specMarkdown: "", taskPlanMarkdown: "", diff: "", mcpTrace: trace, parentId: "req-parent", incrementId: "increment-1" };
}

function agents() {
  return { profiles: () => [], saveProfile: (value: never) => value, profileForPhase: () => { throw new Error("unused"); }, getSession: () => undefined, recordCompletedSession: (value: AgentSession) => value, launch: async () => { throw new Error("unused"); }, readArtifact: async () => "" };
}

async function runStart(restart: boolean) {
  const root = await mkdtemp(join(tmpdir(), "sdd-published-increment-"));
  const repo = join(root, "calculator");
  await mkdir(repo);
  await writeFile(join(repo, "package.json"), "{}");
  execFileSync("git", ["init", "--quiet", repo]);
  const store = new SqliteStore(join(root, "state.sqlite"));
  const mcp = new LocalMcpTraceability();
  store.saveProject(project(repo));
  const child = requirement("req-child", restart ? "running" : "draft");
  store.saveRequirement(child);
  const graph = new RecordingGraph();
  const service = new RequirementWorkflowService(graph, mcp, store, false, async () => {}, async () => {});
  if (restart) {
    graph.snapshot = { values: { requirementId: child.id, projectId: child.projectId, projectRoot: repo, requirementText: child.text, stage: "bootstrap", attempt: 0, maxRetries: 2, validated: false, worktreePath: null, branch: null, checks: [], events: [], approved: false, rejectionReason: null, specMarkdown: "", taskPlanMarkdown: "", diff: "", verificationOutput: "", projectName: "Calculator", mcpTrace: trace, executionTasks: [], terminalStatus: "running" }, next: ["bootstrap"], tasks: [] };
  }
  if (!restart) {
    const validated = await service.validate(child.id);
    assert.equal(validated.statusCode, 200);
  }
  const result = await service.start(child.id, undefined);
  assert.equal(result.statusCode, 200);
  assert.equal(graph.calls.length, 1);
  if (!restart) {
    assert.equal(graph.calls[0]?.input?.requirementId, child.id);
    assert.equal(graph.calls[0]?.input?.stage, "bootstrap");
  } else {
    assert.equal(graph.calls[0]?.input, null);
  }
  assert.equal(store.getRequirement(child.id)?.stage, "validate_runtime");
  assert.equal(store.getRequirement(child.id)?.status, "running");
  store.database.close();
  await rm(root, { recursive: true, force: true });
}

test("published requirement accepts validate then start and enters bootstrap", async () => runStart(false));
test("published requirement can resume its bootstrap checkpoint", async () => runStart(true));


test("increment publication validates and starts the linked requirement workflow", async () => {
  const root = await mkdtemp(join(tmpdir(), "sdd-publish-route-"));
  const repo = join(root, "calculator");
  await mkdir(repo);
  await writeFile(join(repo, "package.json"), "{}");
  execFileSync("git", ["init", "--quiet", repo]);
  const store = new SqliteStore(join(root, "state.sqlite"));
  const parent: Requirement = { ...requirement("req-parent", "completed"), status: "completed", stage: "terminal" };
  store.saveProject(project(repo));
  store.saveRequirement(parent);
  const graph = new RecordingGraph();
  const workflow = new RequirementWorkflowService(graph, new LocalMcpTraceability(), store, false, async () => {}, async () => {});
  let increment: Increment = { id: "increment-1", projectId: "project-1", parentId: parent.id, source: "manual", title: "Tema y copia", text: "Ampliar la UI", criteria: "Criterios observables", revision: 1, status: "draft", requirementId: null, updatedAt: "" };
  const increments = {
    list: () => [increment], get: () => increment, history: () => [increment],
    create: () => increment, edit: () => increment,
    finish: (_projectId: string, _id: string, _revision: number, requirementId: string | null) => {
      increment = { ...increment, status: requirementId ? "published" : "dismissed", requirementId };
      return increment;
    },
  };
  const app = Fastify();
  const agentsPort = { ...agents(), launch: async (input: { workingDirectory: string }) => {
    await mkdir(input.workingDirectory, { recursive: true });
    await writeFile(join(input.workingDirectory, "scope-analysis.json"), JSON.stringify({
      classification: "extend_existing", compatibility: "compatible", targetRequirementId: parent.id,
      summary: "Extiende el requisito padre.", relations: [{ requirementId: parent.id, relation: "extends", explanation: "Añade UI y salida." }], questions: [],
    }));
    return {} as AgentSession;
  } };
  await app.register(registerIncrementRoutes, {
    agents: agentsPort, requireDraftReview: false, increments, store, workflow,
    registerRequirement: async (_project, title, text, localId) => requirement(localId, "draft"),
  });
  try {
    const response = await app.inject({ method: "POST", url: `/api/projects/project-1/increments/${increment.id}/publish`, payload: { revision: increment.revision } });
    assert.equal(response.statusCode, 200, response.body);
    const body = response.json() as { increment: Increment; workflow: { statusCode: number } };
    assert.equal(body.increment.status, "published");
    assert.equal(body.workflow.statusCode, 200);
    assert.equal(graph.calls.length, 1);
    assert.equal(graph.calls[0]?.input?.stage, "bootstrap");
    assert.equal(store.getRequirement(body.increment.requirementId!)?.stage, "validate_runtime");
  } finally {
    await app.close();
    store.database.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("increment publication keeps the scope gate error when the agent produces no analysis file", async () => {
  const increment: Increment = {
    id: "increment-missing-scope", projectId: "project-1", parentId: null, source: "manual",
    title: "Exportar informes", text: "Permitir exportación de los informes en formato CSV.",
    criteria: "El usuario puede descargar un archivo CSV.", revision: 1, status: "draft",
    requirementId: null, updatedAt: "",
  };
  const app = Fastify();
  let published = false;
  await app.register(registerIncrementRoutes, {
    agents: { ...agents(), launch: async () => ({} as AgentSession) },
    requireDraftReview: false,
    increments: { get: () => increment } as never,
    store: {
      getProject: () => project("unused"),
      listRequirements: () => [requirement("req-existing")],
      latestDraftReview: () => undefined,
      addAudit: () => undefined,
    } as never,
    registerRequirement: async () => {
      published = true;
      return requirement("unexpected");
    },
  });
  try {
    const response = await app.inject({
      method: "POST",
      url: `/api/projects/${increment.projectId}/increments/${increment.id}/publish`,
      payload: { revision: increment.revision },
    });
    assert.equal(response.statusCode, 409);
    const error = (response.json() as { error: string }).error;
    assert.match(error, /^No se puede publicar sin un análisis válido: El agente no produjo scope-analysis\.json/);
    assert.doesNotMatch(error, /ENOENT|node:fs/);
    assert.equal(published, false);
  } finally {
    await app.close();
  }
});
