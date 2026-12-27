import { randomUUID } from "node:crypto";
import type { FastifyPluginAsync } from "fastify";
import type { GraphState } from "@sdd-v4/domain";
import { validateRequirementText } from "@sdd-v4/domain";
import { testAuthors, verificationSummary } from "../application/workflow-policy.js";
import { ensureMcpProject, registerRequirement } from "../application/requirement-registration.js";
import { RequirementWorkflowService } from "../application/requirement-workflow-service.js";
import type { RequirementWorkflowStore } from "../ports/requirement-workflow-store.js";
import type { McpTraceabilityPort } from "../ports/traceability.js";
import type { SddWorkflowGraphPort } from "../ports/workflow-graph.js";

type RouteOptions = {
  workflow?: RequirementWorkflowService;
  checkClosure(state: GraphState): Promise<void>;
  graph: SddWorkflowGraphPort;
  mcp: McpTraceabilityPort;
  refinementHostConfigured: boolean;
  prepareRepository(root: string): Promise<void>;
  store: RequirementWorkflowStore;
};

export const registerRequirementRoutes: FastifyPluginAsync<RouteOptions> = async (
  app,
  { checkClosure, graph, mcp, prepareRepository, refinementHostConfigured, store, workflow: suppliedWorkflow },
) => {
  const workflow = suppliedWorkflow ?? new RequirementWorkflowService(
    graph, mcp, store, refinementHostConfigured, checkClosure, prepareRepository,
  );
  const graphRunLocks = new Map<string, { owner: string; ownerToken: string; retained: boolean }>();
  const graphRunRoutes = new Set([
    "/api/requirements/:id/start",
    "/api/requirements/:id/approve",
    "/api/requirements/:id/reject",
  ]);
  app.addHook("onRequest", async (request, reply) => {
    const route = request.routeOptions.url;
    if (!route || !graphRunRoutes.has(route)) return;
    const { id } = request.params as { id?: string };
    if (!id) return;
    // Repeated approve requests keep the established 202 response while the
    // original background invocation owns the thread lock.
    if (route.endsWith("/approve") && workflow.isApprovalRunning(id)) return;
    const ownerToken = randomUUID();
    if (graphRunLocks.has(id) || !store.acquireWorkflowRunLock(id, ownerToken)) {
      return reply.code(409).send({ error: "GRAPH_RUN_ALREADY_ACTIVE" });
    }
    graphRunLocks.set(id, { owner: request.id, ownerToken, retained: false });
  });
  app.addHook("onResponse", async (request) => {
    const route = request.routeOptions.url;
    if (!route || !graphRunRoutes.has(route)) return;
    const { id } = request.params as { id?: string };
    if (!id) return;
    const lock = graphRunLocks.get(id);
    if (lock?.owner === request.id && !lock.retained) {
      graphRunLocks.delete(id);
      store.releaseWorkflowRunLock(id, lock.ownerToken);
    }
  });
  const register = (
    projectId: string,
    title: string,
    text: string,
  ) => {
    const project = store.getProject(projectId);
    if (!project) return Promise.reject(new Error("Proyecto no encontrado."));
    return registerRequirement(store, mcp, project, title, text, `req-${randomUUID()}`);
  };

  app.post("/api/requirements", async (request, reply) => {
    const body = (request.body ?? {}) as Record<string, unknown>;
    const projectId = typeof body.projectId === "string" ? body.projectId : "";
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (!store.getProject(projectId)) {
      return reply.code(404).send({ error: "Proyecto no encontrado." });
    }
    if (!title || text.length < 1) {
      return reply.code(400).send({ error: "Título y descripción son obligatorios." });
    }
    const requirement = await register(projectId, title, text);
    store.saveRequirement(requirement);
    return reply.code(201).send({ requirement, validation: validateRequirementText(text) });
  });

  app.post("/api/requirements/:id/validate", async (request, reply) => {
    const { id } = request.params as { id: string };
    const outcome = await workflow.validate(id);
    return reply.code(outcome.statusCode).send(outcome.body);
  });

  app.post("/api/requirements/:id/start", async (request, reply) => {
    const { id } = request.params as { id: string };
    const experimental = (request.body as { refinement?: unknown } | null)?.refinement;
    const outcome = await workflow.start(id, experimental);
    return reply.code(outcome.statusCode).send(outcome.body);
  });

  app.get("/api/requirements/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    const requirement = store.getRequirement(id);
    if (!requirement) return reply.code(404).send({ error: "Requerimiento no encontrado." });
    const checkpoint = await graph.getState({
      configurable: { thread_id: id },
    });
    const rawState = checkpoint.values as Partial<GraphState>;
    const stale = Object.keys(rawState).length > 0 && (
      !rawState.projectId || (!rawState.worktreePath && rawState.stage !== "bootstrap")
    );
    const state = !stale && Object.keys(checkpoint.values).length > 0
      ? checkpoint.values as GraphState
      : store.loadCheckpoint(id);
    return {
      requirement,
      checkpoint: stale ? null : state ?? null,
      pending: stale ? [] : checkpoint.next,
      events: store.events(id),
      canonical: await mcp.getChangeContext(
        requirement.mcpTrace,
        store.getProject(requirement.projectId)?.name ?? requirement.projectId,
      ),
    };
  });

  app.post("/api/requirements/:id/sync-mcp", async (request, reply) => {
    const { id } = request.params as { id: string };
    const requirement = store.getRequirement(id);
    if (!requirement) return reply.code(404).send({ error: "Requerimiento no encontrado." });
    if (requirement.status !== "completed") {
      return reply.code(409).send({ error: "Solo un run completed puede sincronizar fases finales." });
    }
    const project = store.getProject(requirement.projectId);
    if (!project) return reply.code(404).send({ error: "Proyecto no encontrado." });
    await prepareRepository(project.repoRoot);
    requirement.mcpTrace = await mcp.synchronizeCompletedChange(
      requirement.mcpTrace,
      project.name,
      requirement.taskPlanMarkdown,
      verificationSummary(
        requirement.checks,
        store.loadCheckpoint(id)?.verificationOutput ?? "",
      ),
      testAuthors(store, id),
    );
    store.saveRequirement(requirement);
    return { requirement, canonical: await mcp.getChangeContext(requirement.mcpTrace, project.name) };
  });

  app.post("/api/requirements/:id/accept-final", async (request, reply) => {
    const { id } = request.params as { id: string };
    const requirement = store.getRequirement(id);
    if (!requirement || requirement.status !== "completed") {
      return reply.code(409).send({ error: "Solo un run completed puede aceptar la validación final." });
    }
    const project = store.getProject(requirement.projectId);
    if (!project) return reply.code(404).send({ error: "Proyecto no encontrado." });
    if (requirement.mcpTrace.archiveId) {
      return {
        requirement,
        canonical: await mcp.getChangeContext(requirement.mcpTrace, project.name),
      };
    }
    const tasks = store.loadCheckpoint(id)?.executionTasks ?? [];
    const items = await mcp.getCanvas(requirement.mcpTrace, project.name);
    const pending = tasks.filter((task) =>
      !items.some((item) => item.type === "task" && item.id === task.id && item.status === "done")
    );
    if (!tasks.length || pending.length) {
      return reply.code(409).send({
        error: "TASKS_NOT_CLOSED",
        message: `Falta el cierre de tareas en MCP-SDD. ${pending.map((task) => task.key).join(", ")}`,
      });
    }
    try {
      requirement.mcpTrace = await mcp.acceptFinalValidation(requirement.mcpTrace, project.name);
    } catch (error) {
      return reply.code(409).send({
        error: "CLOSURE_NOT_VERIFIED",
        message: error instanceof Error ? error.message : "Falta verificar el cierre.",
      });
    }
    requirement.updatedAt = new Date().toISOString();
    store.addAudit("mcp.change.archived", `${id} · ${requirement.mcpTrace.archiveId}`);
    store.saveRequirement(requirement);
    return {
      requirement,
      canonical: await mcp.getChangeContext(requirement.mcpTrace, project.name),
    };
  });

  app.post("/api/requirements/:id/approve", async (request, reply) => {
    const { id } = request.params as { id: string };
    const outcome = await workflow.approve(id);
    if (outcome.background) {
      const lock = graphRunLocks.get(id);
      if (lock?.owner === request.id) {
        lock.retained = true;
        const releaseLock = () => {
          if (graphRunLocks.get(id) === lock) {
            graphRunLocks.delete(id);
            store.releaseWorkflowRunLock(id, lock.ownerToken);
          }
        };
        void outcome.background.then(releaseLock, releaseLock);
      }
    }
    return reply.code(outcome.statusCode).send(outcome.body);
  });

  app.post("/api/requirements/:id/reject", async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as Record<string, unknown>;
    const feedback = typeof body.feedback === "string" ? body.feedback.trim() : "";
    const outcome = await workflow.reject(id, feedback);
    return reply.code(outcome.statusCode).send(outcome.body);
  });
};
