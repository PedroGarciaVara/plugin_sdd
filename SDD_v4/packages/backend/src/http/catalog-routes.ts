import type { AgentProfile, CanvasItem } from "@sdd-v4/domain";
import type { FastifyPluginAsync } from "fastify";
import type { AgentRuntime } from "../../../../agent_session/index.js";
import { humanSessionView } from "../../../../agent_session/index.js";
import type { McpTraceabilityPort } from "../../../../flujo_SDD/ports/traceability.js";
import type { SqliteStore } from "../infrastructure/sqlite-store.js";

type RouteOptions = {
  agents: AgentRuntime;
  mcp: McpTraceabilityPort;
  store: SqliteStore;
};

export const registerCatalogRoutes: FastifyPluginAsync<RouteOptions> = async (
  app,
  { agents, mcp, store },
) => {
  app.get("/api/requirements", async () => ({
    requirements: store.listRequirements().map((requirement) => ({
      ...requirement,
      refinementHistory: store.refinementHistory(requirement.id),
    })),
  }));

  app.get("/api/canvas", async (request) => {
    const { projectId } = request.query as { projectId?: string };
    const requirements = store.listRequirements(projectId);
    const canonical: { items: CanvasItem[] } = { items: [] };
    for (const requirement of requirements) {
      const project = store.getProject(requirement.projectId);
      if (!project || !requirement.mcpTrace) continue;
      canonical.items.push(
        ...await mcp.getCanvas(requirement.mcpTrace, project.name),
      );
    }
    const local = requirements.flatMap((requirement) => store.localCanvas(requirement));
    const ids = new Set(canonical.items.map((item) => item.id));
    const signatures = new Set(
      canonical.items.map((item) => `${item.type}:${item.title}`),
    );
    const canonicalTypes = new Set(canonical.items.map((item) => item.type));
    const items = [
      ...canonical.items,
      ...local.filter((item) =>
        !canonicalTypes.has(item.type)
        && !ids.has(item.id)
        && !signatures.has(`${item.type}:${item.title}`),
      ),
    ];
    return {
      items,
      summary: {
        requirements: items.filter((item) => item.type === "requirement").length,
        specifications: items.filter((item) => item.type === "specification").length,
        taskPlans: items.filter((item) => item.type === "task_plan").length,
        tests: items.filter((item) => item.type === "test").length,
      },
    };
  });

  app.get("/api/agents", async () => ({ agents: agents.profiles() }));

  app.put("/api/agents/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as Record<string, unknown>;
    const profile = agents.profiles().find((item) => item.id === id);
    if (!profile) return reply.code(404).send({ error: "Subagente no encontrado." });
    const updated = {
      ...profile,
      name: typeof body.name === "string" ? body.name.trim() : profile.name,
      model: typeof body.model === "string" ? body.model.trim() : profile.model,
      description: typeof body.description === "string"
        ? body.description.trim()
        : profile.description,
      instructions: typeof body.instructions === "string"
        ? body.instructions.trim()
        : profile.instructions,
      enabled: typeof body.enabled === "boolean" ? body.enabled : profile.enabled,
      toolPolicy: body.toolPolicy && typeof body.toolPolicy === "object"
        ? body.toolPolicy as AgentProfile["toolPolicy"]
        : agents.profiles().find((item) => item.id === id)!.toolPolicy,
    };
    if (!updated.name || !updated.model || !updated.instructions) {
      return reply.code(400).send({
        error: "name, model e instructions son obligatorios.",
      });
    }
    try {
      return { agent: agents.saveProfile(updated) };
    } catch (error) {
      return reply.code(400).send({ error: error instanceof Error ? error.message : "Política de herramientas inválida." });
    }
  });

  app.get("/api/sessions", async (request) => {
    const { requirementId } = request.query as { requirementId?: string };
    return {
      sessions: store.listAgentSessions(requirementId).map(humanSessionView),
    };
  });

  app.get("/api/sessions/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    const session = store.getAgentSession(id);
    if (!session) return reply.code(404).send({ error: "Sesión no encontrada." });
    return { session: humanSessionView(session) };
  });

  app.get("/api/audit", async () => ({ events: store.listAudit() }));
};
