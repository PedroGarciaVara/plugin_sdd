import { isAbsolute } from "node:path";
import type { Project } from "@sdd-v4/domain";
import { isSafeProjectName } from "@sdd-v4/domain";
import type { FastifyPluginAsync } from "fastify";
import type { McpTraceabilityPort } from "../../flujo_SDD/ports/traceability.js";
import type { IncrementStore } from "../../flujo_SDD/adapters/increment-store.js";
import {
  ProjectRegistrationError,
  registerProject,
} from "../project-registration.js";
import type { SqliteStore } from "../../packages/backend/src/infrastructure/sqlite-store.js";

type RouteOptions = {
  increments: IncrementStore;
  mcp: McpTraceabilityPort;
  store: SqliteStore;
};

export const registerProjectRoutes: FastifyPluginAsync<RouteOptions> = async (
  app,
  { increments, mcp, store },
) => {
  const pendingProjectCreations = new Map<
    string,
    Promise<{ project: Project; idempotent: boolean }>
  >();

  app.get("/api/projects", async () => ({
    projects: store.listProjects().filter(
      (project) =>
        project.mcpStatus !== "archived"
        && project.mcpStatus !== "pending",
    ),
  }));

  app.delete("/api/projects/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    const project = store.getProject(id);
    if (!project) {
      return reply.code(404).send({ error: "Proyecto no encontrado." });
    }
    if (
      (request.body as { confirmName?: string } | null)?.confirmName !== project.name
    ) {
      return reply.code(409).send({
        error: "Escribe el nombre exacto del proyecto para confirmar.",
      });
    }
    if (project.mcpStatus === "archived") return { archived: true };
    if (increments.list(id).some((item) => item.status === "draft")) {
      return reply.code(409).send({
        error: "Publica o descarta los borradores pendientes antes de archivar.",
      });
    }
    if (
      !project.mcpProjectId
      || store.listRequirements(id).some((item) => item.status !== "completed")
    ) {
      return reply.code(409).send({
        error: "Se necesita un proyecto registrado y todos sus requerimientos finalizados.",
      });
    }
    try {
      await mcp.archiveProject(
        project.mcpProjectId,
        project.name,
        project.workspaceRoot,
      );
    } catch (error) {
      return reply.code(409).send({
        error: error instanceof Error
          ? error.message
          : "Error al archivar en MCP-SDD.",
      });
    }
    store.saveProject({ ...project, mcpStatus: "archived" });
    store.addAudit(
      "project.archived",
      `${project.name} · ${project.mcpProjectId}`,
    );
    return { archived: true };
  });

  app.post("/api/projects", async (request, reply) => {
    const body = (request.body ?? {}) as Record<string, unknown>;
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const workspaceRoot = typeof body.workspaceRoot === "string"
      ? body.workspaceRoot.trim()
      : "";
    if (!isSafeProjectName(name)) {
      return reply.code(400).send({ error: "Nombre de proyecto no válido." });
    }
    if (!isAbsolute(workspaceRoot)) {
      return reply.code(400).send({
        error: "workspaceRoot debe ser una ruta absoluta.",
      });
    }
    try {
      const result = await registerProject(
        { name, workspaceRoot, body },
        { store, mcp, pendingProjectCreations },
      );
      return reply.code(result.idempotent ? 200 : 201).send(result);
    } catch (error) {
      if (error instanceof ProjectRegistrationError) {
        return reply.code(error.statusCode).send({
          error: error.message,
          code: error.code,
        });
      }
      return reply.code(502).send({
        error: error instanceof Error
          ? error.message
          : "No se pudo completar el registro en MCP.",
        code: "MCP_REGISTRATION_FAILED",
      });
    }
  });
};
