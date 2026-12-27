import type { FastifyInstance } from "fastify";
import type { SqliteStore } from "../infrastructure/sqlite-store.js";

export function registerMutationLocks(app: FastifyInstance, store: SqliteStore): void {
  const busyProjects = new Map<string, { owner: string; locksDrafts: boolean }>();
  app.addHook("preHandler", async (request, reply) => {
    const route = request.routeOptions.url;
    const archive = route === "/api/projects/:id" && request.method === "DELETE";
    const incremental = route?.startsWith("/api/projects/:projectId/increments")
      && request.method !== "GET";
    if (
      !archive
      && !incremental
      && !(request.method === "POST" && route?.startsWith("/api/requirements"))
    ) {
      return;
    }
    const { id } = request.params as { id?: string };
    const projectId = incremental
      ? (request.params as { projectId: string }).projectId
      : archive
        ? id
        : id
          ? store.getRequirement(id)?.projectId
          : (request.body as { projectId?: string } | null)?.projectId;
    if (!projectId || typeof projectId !== "string") return;
    if (incremental && !store.getProject(projectId)) {
      return reply.code(404).send({ error: "Proyecto no encontrado." });
    }
    if (
      !archive
      && ["archived", "pending"].includes(store.getProject(projectId)?.mcpStatus ?? "")
    ) {
      return reply.code(409).send({ error: "El proyecto no está activo." });
    }
    const publishing = incremental
      && (request.params as { action?: string }).action === "publish";
    const active = busyProjects.get(projectId);
    if (incremental && !publishing && !active?.locksDrafts) return;
    if (active) {
      return reply.code(409).send({ error: "El proyecto tiene una operación en curso." });
    }
    busyProjects.set(projectId, {
      owner: request.id,
      locksDrafts: archive || Boolean(publishing),
    });
  });
  app.addHook("onResponse", async (request) => {
    for (const [id, lock] of busyProjects) {
      if (lock.owner === request.id) busyProjects.delete(id);
    }
  });
}
