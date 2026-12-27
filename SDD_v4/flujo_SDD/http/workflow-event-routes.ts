import { timingSafeEqual } from "node:crypto";
import type { FastifyPluginAsync } from "fastify";
import type { RequirementWorkflowStore } from "../ports/requirement-workflow-store.js";
import type { ResumeLeasePort } from "../ports/resume-lease.js";
import type { SddWorkflowGraphPort } from "../ports/workflow-graph.js";

type RouteOptions = {
  graph: SddWorkflowGraphPort;
  resumeEventToken: string | null | undefined;
  resumeLeases: ResumeLeasePort;
  store: Pick<RequirementWorkflowStore, "getRequirement">;
};

export const registerWorkflowEventRoutes: FastifyPluginAsync<RouteOptions> = async (
  app,
  { graph, resumeEventToken, resumeLeases, store },
) => {
  app.post("/api/workflow-events/resume", async (request, reply) => {
    if (!resumeEventToken || resumeEventToken.length < 24) {
      return reply.code(404).send({ error: "Disparador desactivado." });
    }
    const auth = Buffer.from(request.headers.authorization ?? "");
    const expected = Buffer.from(`Bearer ${resumeEventToken}`);
    if (auth.length !== expected.length || !timingSafeEqual(auth, expected)) {
      return reply.code(401).send({ error: "Evento no autenticado." });
    }
    const { eventId, projectId, threadId } = (request.body ?? {}) as Record<string, unknown>;
    const valid = (value: unknown): value is string =>
      typeof value === "string" && /^[\w-]{1,128}$/.test(value);
    if (!valid(eventId) || !valid(projectId) || !valid(threadId)) {
      return reply.code(400).send({ error: "Identificadores inválidos." });
    }
    const requirement = store.getRequirement(threadId);
    if (!requirement || requirement.projectId !== projectId) {
      return reply.code(404).send({ error: "Hilo no encontrado." });
    }
    const claimed = resumeLeases.claim(eventId, projectId, threadId);
    if (claimed.status === "replay") return { status: "replay" };
    if (claimed.status !== "claimed") {
      return reply.code(409).send({ error: claimed.status });
    }
    let completed = false;
    try {
      const snapshot = await graph.getState({
        configurable: { thread_id: threadId },
      });
      if (
        requirement.status !== "running"
        || !snapshot.next.length
        || snapshot.tasks.some((task) => task.interrupts.length)
        || snapshot.next.some((name) =>
          name === "human_approval" || name === "commit"
        )
      ) {
        return reply.code(409).send({
          error: "El hilo requiere una acción humana o no se puede reanudar.",
        });
      }
      const result = await app.inject({
        method: "POST",
        url: `/api/requirements/${encodeURIComponent(threadId)}/start`,
        payload: {},
      });
      completed = result.statusCode >= 200 && result.statusCode < 300;
      return reply.code(result.statusCode).send({
        status: completed ? "resumed" : "not_resumed",
      });
    } finally {
      resumeLeases.finish(
        eventId,
        claimed.leaseToken,
        completed ? "completed" : "failed",
      );
    }
  });
};
