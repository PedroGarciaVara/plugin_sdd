import type { FastifyPluginAsync } from "fastify";
import type { GraphState, WorkflowGraphRun } from "@sdd-v4/domain";
import type { CredentialStore } from "../../../../credentials/credential-store.js";
import type { FactoryConfiguration } from "../../../../project_configuration/runtime/index.js";
import { qualityHealthMatrix } from "../quality-health.js";
import { inspectWorkflowGraph } from "../../../../flujo_SDD/grafo/workflow-topology.js";
import type { SqliteStore } from "../infrastructure/sqlite-store.js";
import {
  buildOptimizationReport,
  collectOptimizationEvidence,
  optimizationConfig,
} from "../../../../skill_optimization/index.js";
import { refinementInsights } from "../../../../flujo_SDD/application/refinement-insights.js";
import type { McpTraceabilityPort } from "../../../../flujo_SDD/ports/traceability.js";

type RouteOptions = {
  configuration: FactoryConfiguration;
  credentials: CredentialStore;
  graph: Parameters<typeof inspectWorkflowGraph>[0] & {
    getState(input: { configurable: { thread_id: string } }): Promise<{
      values: Record<string, unknown>;
      next: string[];
    }>;
  };
  mcp: McpTraceabilityPort;
  agentRuntime: "fixture" | "copilot";
  store: SqliteStore;
};

export const registerObservabilityRoutes: FastifyPluginAsync<RouteOptions> = async (
  app,
  { configuration, credentials, graph, mcp, agentRuntime, store },
) => {
  app.get("/api/health", async () => ({
    ok: true,
    app: "SDD Local",
    version: "4.0.0",
    loopbackOnly: true,
    sqlite: true,
    mcp: mcp.mode,
    agentRuntime,
  }));

  app.get("/api/quality/health", async () => qualityHealthMatrix(configuration, mcp));

  app.get("/api/langgraph/topology", async () => ({
    graph: await inspectWorkflowGraph(graph),
    studio: {
      command: "npm run studio",
      apiUrl: "http://127.0.0.1:2024",
      webUrl: "https://smith.langchain.com/studio/?baseUrl=http://127.0.0.1:2024",
      localOnly: true,
      tracing: false,
    },
  }));

  app.get("/api/langgraph/studio-health", async () => {
    try {
      const response = await fetch("http://127.0.0.1:2024/ok", {
        signal: AbortSignal.timeout(1_000),
      });
      return {
        running: response.ok,
        detail: response.ok ? "Agent Server local disponible." : `HTTP ${response.status}`,
      };
    } catch (error) {
      return {
        running: false,
        detail: error instanceof Error ? error.message : "Agent Server local no disponible.",
      };
    }
  });

  app.get("/api/projects/:projectId/agent-sessions/:sessionId/optimization-preview", async (request, reply) => {
    const { projectId, sessionId } = request.params as {
      projectId: string;
      sessionId: string;
    };
    const config = optimizationConfig(
      configuration.environment.SDD_SKILL_OPTIMIZATION_PREVIEW,
    );
    if (!config.enabled) {
      return reply.code(404).send({ error: "Vista previa de optimización desactivada." });
    }
    const session = store.getAgentSession(sessionId);
    if (!session || session.projectId !== projectId) {
      return reply.code(404).send({ error: "Sesión no encontrada." });
    }
    if (!session.finishedAt) {
      return reply.code(409).send({ error: "La sesión aún no ha terminado." });
    }
    const requirement = store.getRequirement(session.requirementId);
    if (!requirement || requirement.projectId !== projectId) {
      return reply.code(404).send({ error: "Requisito de la sesión no encontrado." });
    }
    const collection = collectOptimizationEvidence({
      requirement,
      sessions: store.listAgentSessions(requirement.id),
      checkpoint: store.loadCheckpoint(requirement.id),
      refinementHistory: store.refinementHistory(requirement.id),
    });
    const summaryEvents = collection.evidence.map((event) => {
      const sessionForEvent = event.correlation.sessionId
        ? store.getAgentSession(event.correlation.sessionId)
        : undefined;
      const role = sessionForEvent?.phase ?? "unknown";
      const category = event.kind === "user_feedback" ? "correction"
        : event.kind === "requirement_amendment" ? "proposal"
          : event.kind === "test_run_failed" ? "error" : "check";
      const outcome = event.kind === "test_run_passed" ? "PASS"
        : event.kind === "test_run_failed" ? "FAIL"
          : event.kind === "test_run_not_run" ? "NOT_RUN"
            : sessionForEvent?.status === "blocked" ? "BLOCKED"
              : sessionForEvent?.status === "error" ? "FAIL" : "NOT_RUN";
      return {
        id: event.eventId,
        sessionId: event.correlation.sessionId ?? session.id,
        projectId,
        changeId: event.correlation.changeId,
        role,
        phase: event.correlation.phase,
        category,
        outcome,
        evidenceCount: 1,
      } as const;
    });
    const startedAt = store.listAgentSessions(requirement.id)
      .map((item) => item.startedAt).sort()[0] ?? session.startedAt;
    const finishedAt = store.listAgentSessions(requirement.id)
      .flatMap((item) => item.finishedAt ? [item.finishedAt] : []).sort().at(-1) ?? session.finishedAt;
    return {
      report: buildOptimizationReport({
        enabled: true,
        reportId: `${session.id}.optimization`,
        generatedAt: new Date().toISOString(),
        from: startedAt,
        to: finishedAt,
        coverage: collection.coverage,
        cause: collection.coverage === "interrupted" ? "session_interrupted"
          : collection.coverage === "partial" ? "collection_error" : "none",
        events: summaryEvents,
      }),
      collection,
      mail: "preview_only",
    };
  });

  app.get("/api/projects/:projectId/refinement-insights", async (request, reply) => {
    const { projectId } = request.params as { projectId: string };
    if (!store.getProject(projectId)) {
      return reply.code(404).send({ error: "Proyecto no encontrado." });
    }
    return {
      proposals: refinementInsights(
        store.listRequirements(projectId).map((requirement) => ({
          id: requirement.id,
          attempts: store.loadCheckpoint(requirement.id)?.verificationAttempts ?? [],
        })),
      ),
    };
  });

  app.get("/api/requirements/:id/tool-traces", async (request, reply) => {
    const { id } = request.params as { id: string };
    const requirement = store.getRequirement(id);
    if (!requirement) {
      return reply.code(404).send({ error: "Requisito no encontrado." });
    }
    const checkpoint = store.loadCheckpoint(id);
    const commit = requirement.mcpTrace?.gitCommit ?? null;
    return {
      projectId: requirement.projectId,
      requirementId: id,
      delivery: {
        branch: requirement.branch,
        commit,
        pullRequest: null,
        status: commit && requirement.status === "completed"
          ? "integrated"
          : requirement.branch
            ? "work_branch"
            : "unlinked",
      },
      attempt: checkpoint?.attempt ?? requirement.attempt,
      sessions: store.listAgentSessions(id).map((session) => ({
        id: session.id,
        taskId: session.taskId,
        attempt: session.attempt ?? null,
        phase: session.phase,
        status: session.status,
        calls: session.toolTrace ?? [],
        capture: session.toolTrace === undefined
          ? "unavailable"
          : session.toolTraceTruncated
            ? "partial"
            : "recorded",
      })),
    };
  });

  app.get("/api/langgraph/runs/:requirementId", async (request, reply) => {
    const { requirementId } = request.params as { requirementId: string };
    const requirement = store.getRequirement(requirementId);
    if (!requirement) return reply.code(404).send({ error: "Run no encontrado." });
    const snapshot = await graph.getState({
      configurable: { thread_id: requirementId },
    });
    const graphCheckpoint = Object.keys(snapshot.values).length > 0
      ? snapshot.values as GraphState
      : store.loadCheckpoint(requirementId) ?? null;
    const run: WorkflowGraphRun = {
      requirement,
      checkpoint: graphCheckpoint,
      pendingNodes: snapshot.next,
      checkpointStats: store.langgraphCheckpointStats(requirementId),
      sessions: store.listAgentSessions(requirementId),
      events: store.events(requirementId),
    };
    return { run };
  });

  app.get("/api/mcp/health", async () => {
    const health = await mcp.health();
    return {
      ...health,
      mode: mcp.mode,
      authoritative: health.healthy,
      hostApprovalReady: mcp.hostApprovalReady,
      hostStorage: "encrypted-sdd-v4",
    };
  });

  app.post("/api/mcp/configure-host", async (request, reply) => {
    const body = (request.body ?? {}) as Record<string, unknown>;
    const url = typeof body.hostDatabaseUrl === "string"
      ? body.hostDatabaseUrl.trim()
      : "";
    if (!url) return reply.code(400).send({ error: "URL del rol host obligatoria." });
    try {
      await mcp.testHostDatabase(url);
      if (mcp.mode !== "test") await credentials.setHostDatabaseUrl(url);
      return reply.code(204).send();
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Configuración no válida.";
      return reply.code(400).send({
        error: `${reason} Verifica contraseña y codificación URL; caracteres reservados deben codificarse en %.`,
      });
    }
  });

  app.delete("/api/mcp/configure-host", async (_request, reply) => {
    if (mcp.mode !== "test") await credentials.clearHostDatabaseUrl();
    mcp.clearHostDatabase();
    return reply.code(204).send();
  });
};
