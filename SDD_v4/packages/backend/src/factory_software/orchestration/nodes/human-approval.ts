import { interrupt } from "@langchain/langgraph";
import { audit } from "../../../flow_sdd/application/workflow-policy.js";
import { workflowNode, type WorkflowDependencies } from "../workflow-node.js";

export const humanApprovalNode = ({ store }: WorkflowDependencies) => workflowNode(store, (state) => {
  const decision = interrupt<Record<string, unknown>, { approved: boolean; feedback?: string }>({
    kind: "human_approval", requirementId: state.requirementId,
    summary: state.checks.at(-1)?.summary ?? "Revisión requerida.", diff: state.diff,
  });
  return {
    approved: decision.approved,
    stage: decision.approved ? "commit" : "implement",
    executionTaskIndex: decision.approved ? state.executionTaskIndex ?? state.refinementIndex ?? 0 : 0,
    terminalStatus: "running",
    rejectionReason: decision.approved ? null : decision.feedback ?? "Rechazado sin detalle.",
    events: audit(state, "human_approval", decision.approved ? "Aprobación humana recibida." : `Rechazo humano recibido: ${decision.feedback ?? "sin detalle"}.`),
  };
});
