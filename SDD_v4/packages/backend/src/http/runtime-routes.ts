import type { FastifyPluginAsync } from "fastify";
import type { EventBus } from "../infrastructure/event-bus.js";
import type { SqliteStore } from "../infrastructure/sqlite-store.js";

type RouteOptions = { events: EventBus; store: SqliteStore };

export const registerRuntimeRoutes: FastifyPluginAsync<RouteOptions> = async (
  app,
  { events, store },
) => {
  app.get("/api/tasks", async () => ({
    tasks: store.listRequirements().map((requirement) => ({
      id: requirement.id,
      title: requirement.title,
      status: requirement.status,
      stage: requirement.stage,
    })),
  }));

  app.get("/api/events", async (request, reply) => {
    reply.hijack();
    reply.raw.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    });
    reply.raw.write(`event: ready\ndata: ${JSON.stringify({ ok: true })}\n\n`);
    const unsubscribe = events.subscribe((event) =>
      reply.raw.write(`event: sdd\ndata: ${JSON.stringify(event)}\n\n`)
    );
    request.raw.on("close", () => {
      unsubscribe();
      reply.raw.end();
    });
  });
};
