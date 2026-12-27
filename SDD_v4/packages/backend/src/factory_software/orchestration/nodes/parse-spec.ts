import { audit } from "../../../flow_sdd/application/workflow-policy.js";
import { workflowNode, type WorkflowDependencies } from "../workflow-node.js";

export const parseSpecNode = ({ agents, mcp, store }: WorkflowDependencies) => workflowNode(store, async (state) => {
  const reviewId = store.getRequirement(state.requirementId)?.reviewThreadId;
  const review = reviewId ? store.getRequirementReview(reviewId, state.projectId) : undefined;
  if (reviewId && (!review || review.cycle !== "technical" || !review.functional_approved
    || review.functional_agreement?.draft_version !== review.draft_version || !review.spec_ready
    || review.pending_questions.length || state.mcpTrace.requirementStatus !== "approved")) {
    throw new Error("No se puede generar la SPEC sin revisión técnica y aprobación del requisito.");
  }
  if (review && mcp.mode !== "test") {
    const canonical = (await mcp.getCanvas(state.mcpTrace, state.projectName)).find(
      (item) => item.type === "requirement" && item.id === state.mcpTrace.requirementId,
    );
    if (canonical?.status !== "approved") throw new Error("La versión canónica del requisito no está aprobada.");
  }
  const reviewedContext = review ? JSON.stringify({
    agreement: review.functional_agreement,
    technical: review.coverage_notes,
    decisions: review.qa_history,
  }) : "";
  const session = await agents.launch({
    projectId: state.projectId,
    requirementId: state.requirementId,
    operation: { node: "parse_spec", goal: state.requirementText },
    phase: "requirements",
    workingDirectory: state.worktreePath!,
    prompt: `REQUERIMIENTO: ${state.requirementText}\n${state.scopeContext ?? ""}\n${reviewedContext}\nEscribe spec.md en la raíz del worktree para este requisito, sustituyendo cualquier especificación anterior. No edites código.`,
  });
  const specification = await agents.readArtifact(session, "spec.md");
  return {
    specMarkdown: specification,
    mcpTrace: await mcp.createSpecification(state.mcpTrace, state.projectName, specification),
    stage: "validate_requirement",
    events: audit(state, "parse_spec", "SPEC creada como borrador canónico; pendiente de aprobación independiente."),
  };
});
