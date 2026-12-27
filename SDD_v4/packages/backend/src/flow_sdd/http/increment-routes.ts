import type { Project, Requirement } from "@sdd-v4/domain";
import { validateRequirementText } from "@sdd-v4/domain";
import type { FastifyPluginAsync } from "fastify";
import type { SddAgentRuntimePort } from "../ports/agents.js";
import { enrichDraft } from "../../enrich-draft.js";
import type { RequirementWorkflowStore } from "../ports/requirement-workflow-store.js";
import type { IncrementPort } from "../ports/increments.js";

type RouteOptions = {
  agents: SddAgentRuntimePort;
  requireDraftReview: boolean;
  increments: IncrementPort;
  registerRequirement(
    project: Project,
    title: string,
    text: string,
    localId: string,
  ): Promise<Requirement>;
  store: RequirementWorkflowStore;
};

type IncrementParams = { projectId: string; id: string };

export const registerIncrementRoutes: FastifyPluginAsync<RouteOptions> = async (
  app,
  { agents, requireDraftReview, increments, registerRequirement, store },
) => {
  const enriching = new Set<string>();
  const base = "/api/projects/:projectId/increments";

  app.get(base, async (request) => ({
    increments: increments.list(
      (request.params as IncrementParams).projectId,
    ),
  }));

  app.get(`${base}/:id/history`, async (request) => {
    const { projectId, id } = request.params as IncrementParams;
    return { history: increments.history(projectId, id) };
  });

  app.post(base, async (request, reply) => {
    const { projectId } = request.params as IncrementParams;
    const body = (request.body ?? {}) as {
      parentId?: string | null;
      title: string;
      text?: string;
      criteria?: string;
    };
    const parentId = body.parentId ?? null;
    if (
      parentId !== null
      && (
        typeof parentId !== "string"
        || store.getRequirement(parentId)?.projectId !== projectId
      )
    ) {
      return reply.code(400).send({
        error: "El requisito de origen no pertenece a este proyecto.",
      });
    }
    try {
      return {
        increment: increments.create(projectId, {
          parentId,
          title: body.title,
          text: body.text ?? "",
          criteria: body.criteria ?? "",
        }),
      };
    } catch {
      return reply.code(400).send({
        error: "Revisa el título y el tamaño del borrador.",
      });
    }
  });

  app.put(`${base}/:id`, async (request, reply) => {
    const { projectId, id } = request.params as IncrementParams;
    const body = (request.body ?? {}) as {
      revision: number;
      title: string;
      text: string;
      criteria: string;
    };
    try {
      return {
        increment: increments.edit(projectId, id, body.revision, body),
      };
    } catch {
      return reply.code(409).send({
        error: "Comprueba el borrador y su revisión. Recarga si ya ha cambiado.",
      });
    }
  });

  app.post(`${base}/:id/:action`, async (request, reply) => {
    const { projectId, id, action } = request.params as IncrementParams & {
      action: string;
    };
    const item = increments.get(projectId, id);
    const project = store.getProject(projectId);
    if (!item || !project || !["publish", "dismiss", "enrich"].includes(action)) {
      return reply.code(404).send({ error: "Borrador o acción no encontrados." });
    }
    const revision = (request.body as { revision?: number })?.revision;
    if (revision !== item.revision || item.status !== "draft") {
      return reply.code(409).send({
        error: "Este borrador ha cambiado. Recarga antes de continuar.",
      });
    }
    if (action === "enrich") {
      if (enriching.has(id)) {
        return reply.code(409).send({
          error: "Ya se está preparando una propuesta.",
        });
      }
      enriching.add(id);
      try {
        const parent = item.parentId
          ? store.getRequirement(item.parentId)
          : undefined;
        const proposal = await enrichDraft(
          agents,
          item,
          parent?.projectId === projectId ? parent.text : "",
        );
        if (increments.get(projectId, id)?.revision !== revision) {
          return reply.code(409).send({
            error: "Ha cambiado el borrador. Revisa la versión actual.",
          });
        }
        return { proposal };
      } catch {
        return reply.code(502).send({
          error: "No se pudo generar la propuesta. Revisa la sesión del agente de requisitos.",
        });
      } finally {
        enriching.delete(id);
      }
    }
    if (action === "dismiss") {
      return { increment: increments.finish(projectId, id, revision, null) };
    }
    const review = store.latestDraftReview(projectId, id);
    if (
      (review || requireDraftReview)
      && (
        !review
        || review.draft_version !== revision
        || review.cycle !== "technical"
        || !review.functional_approved
        || review.functional_agreement?.draft_version !== revision
        || !review.spec_ready
        || review.pending_questions.length
      )
    ) {
      return reply.code(409).send({
        error: "Completa las revisiones funcional y técnica de esta versión del borrador.",
      });
    }
    if (!validateRequirementText(item.text).valid || !item.criteria.trim()) {
      return reply.code(422).send({
        error: "Escribe una descripción de al menos 10 caracteres y criterios de aceptación.",
      });
    }
    const parent = item.parentId
      ? store.getRequirement(item.parentId)
      : undefined;
    if (item.parentId && parent?.projectId !== projectId) {
      return reply.code(409).send({ error: "Origen inválido." });
    }
    const text = [
      item.text.trim(),
      "Criterios de aceptación",
      item.criteria.trim(),
      ...(parent
        ? [`Requisito de origen en MCP-SDD: ${parent.mcpTrace.requirementId}`]
        : []),
    ].join("\n\n");
    const requirement = await registerRequirement(
      project,
      item.title,
      text,
      `req-${item.id}`,
    );
    requirement.parentId = item.parentId;
    requirement.incrementId = id;
    if (review) requirement.reviewThreadId = review.thread_id;
    const increment = store.transaction(() => {
      store.saveRequirement(requirement);
      const finished = increments.finish(projectId, id, revision, requirement.id);
      store.addAudit(
        "increment.published",
        `${id} · r${revision} · ${requirement.id}`,
      );
      return finished;
    });
    return { increment };
  });
};
