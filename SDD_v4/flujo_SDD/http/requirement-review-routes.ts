import { randomUUID } from "node:crypto";
import type { FastifyPluginAsync } from "fastify";
import {
  createRequirementReviewState,
  reduceRequirementReview,
  type RequirementReviewState,
} from "@sdd-v4/domain/requirement-review";
import type { SddAgentRuntimePort } from "../ports/agents.js";
import { advanceReview } from "../application/draft-reviewer.js";
import type { RequirementWorkflowStore } from "../ports/requirement-workflow-store.js";
import type { IncrementPort } from "../ports/increments.js";

type RouteOptions = {
  agents: SddAgentRuntimePort;
  increments: Pick<IncrementPort, "get">;
  simulation: boolean;
  store: Pick<RequirementWorkflowStore, "getProject" | "getRequirementReview" | "latestDraftReview" | "saveRequirementReview">;
};

export const registerRequirementReviewRoutes: FastifyPluginAsync<RouteOptions> = async (
  app,
  { agents, increments, simulation, store },
) => {
  app.post("/api/requirements/review", async (request, reply) => {
    const body = (request.body ?? {}) as Record<string, unknown>;
    const projectId = typeof body.projectId === "string" ? body.projectId : "";
    const draftId = typeof body.draftId === "string" ? body.draftId : "";
    const draftVersion = Number(body.draftVersion);
    if (!store.getProject(projectId)) {
      return reply.code(404).send({ error: "Proyecto no encontrado." });
    }
    const draft = increments.get(projectId, draftId);
    if (!draft) {
      return reply.code(404).send({
        error: "Borrador no encontrado en este proyecto.",
      });
    }
    if (draft.revision !== draftVersion) {
      return reply.code(409).send({
        error: "DRAFT_VERSION_CONFLICT",
        currentVersion: draft.revision,
      });
    }
    if (draft.status !== "draft") {
      return reply.code(409).send({
        error: "El borrador ya no admite revisión.",
      });
    }
    const requirementInput = [draft.title, draft.text, draft.criteria]
      .filter(Boolean)
      .join("\n");
    if (!draft.text.trim() || requirementInput.length < 1) {
      return reply.code(400).send({ error: "requirementInput es obligatorio." });
    }
    const latest = store.latestDraftReview(projectId, draftId);
    const current = latest?.draft_version === draftVersion ? latest : undefined;
    if (body.threadId !== undefined && body.threadId !== current?.thread_id) {
      return reply.code(409).send({ error: "REVIEW_DRAFT_MISMATCH" });
    }
    let state = current;
    if (
      state
      && (
        state.draft_id !== draftId
        || state.draft_version !== draftVersion
        || state.requirement_input !== requirementInput
      )
    ) {
      return reply.code(409).send({ error: "REVIEW_DRAFT_MISMATCH" });
    }
    state ??= createRequirementReviewState({
      thread_id: randomUUID(),
      project_id: projectId,
      draft_id: draftId,
      draft_version: draftVersion,
      requirement_input: requirementInput,
      reviewer_id: "requirement-reviewer",
    });
    try {
      state = await advanceReview(agents, state, simulation);
    } catch (error) {
      return reply.code(502).send({
        error: "El revisor no devolvió un lote válido.",
        detail: error instanceof Error ? error.message : "Error de revisión desconocido.",
      });
    }
    if (increments.get(projectId, draftId)?.revision !== draftVersion) {
      return reply.code(409).send({ error: "REVIEW_DRAFT_STALE" });
    }
    store.saveRequirementReview(state);
    return reply.code(200).send(reviewResponse(state));
  });

  app.get("/api/requirements/review/:threadId", async (request, reply) => {
    const { threadId } = request.params as { threadId: string };
    const { projectId } = request.query as { projectId?: string };
    const state = projectId
      ? store.getRequirementReview(threadId, projectId)
      : undefined;
    if (!state) {
      return reply.code(404).send({
        error: "Revisión no encontrada en este proyecto.",
      });
    }
    const draft = increments.get(projectId!, state.draft_id);
    if (
      !draft
      || draft.revision !== state.draft_version
      || draft.status !== "draft"
      || store.latestDraftReview(state.project_id, state.draft_id)?.thread_id !== threadId
    ) {
      return reply.code(409).send({ error: "REVIEW_DRAFT_STALE" });
    }
    return reviewResponse(state);
  });

  app.post("/api/requirements/review/:threadId/resume", async (request, reply) => {
    const { threadId } = request.params as { threadId: string };
    const body = (request.body ?? {}) as Record<string, unknown>;
    const projectId = typeof body.projectId === "string" ? body.projectId : "";
    const state = store.getRequirementReview(threadId, projectId);
    if (!state) {
      return reply.code(404).send({
        error: "Revisión no encontrada en este proyecto.",
      });
    }
    const draft = increments.get(projectId, state.draft_id);
    if (
      !draft
      || draft.revision !== state.draft_version
      || draft.status !== "draft"
      || store.latestDraftReview(state.project_id, state.draft_id)?.thread_id !== threadId
    ) {
      return reply.code(409).send({ error: "REVIEW_DRAFT_STALE" });
    }
    try {
      const type = body.action;
      let updated = state;
      if (type === "answer" || type === "doubt" || type === "not_applicable") {
        if (body.questionId !== state.pending_questions[0]?.id) {
          return reply.code(409).send({ error: "STALE_QUESTION" });
        }
        updated = reduceRequirementReview(state, {
          type,
          question_id: String(body.questionId),
          text: typeof body.text === "string" ? body.text : "",
        } as never);
      } else if (type === "begin_technical") {
        updated = reduceRequirementReview(state, { type: "begin_technical" });
      } else if (type === "approve_functional") {
        updated = reduceRequirementReview(state, { type: "approve_functional" });
      } else if (type === "reject_functional") {
        updated = reduceRequirementReview(state, { type: "reject_functional" });
      } else {
        return reply.code(400).send({ error: "UNKNOWN_ACTION" });
      }
      updated = await advanceReview(agents, updated, simulation);
      if (
        increments.get(projectId, state.draft_id)?.revision !== state.draft_version
        || JSON.stringify(
          store.getRequirementReview(threadId, projectId),
        ) !== JSON.stringify(state)
      ) {
        return reply.code(409).send({ error: "REVIEW_DRAFT_STALE" });
      }
      store.saveRequirementReview(updated);
      return reviewResponse(updated);
    } catch (error) {
      return reply.code(400).send({
        error: "INVALID_REVIEW_ACTION",
        message: error instanceof Error ? error.message : "Acción inválida.",
      });
    }
  });
};

function reviewResponse(state: RequirementReviewState) {
  const question = state.pending_questions[0];
  return {
    threadId: state.thread_id,
    state,
    interrupt: question
      ? {
          ...question,
          question_id: question.id,
          remaining_in_batch: state.pending_questions.length,
          answered_count: state.qa_history.length,
          actions: ["answer", "doubt"],
        }
      : null,
  };
}
