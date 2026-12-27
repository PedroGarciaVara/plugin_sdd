import { interrupt } from "@langchain/langgraph";
import { audit } from "../../../flow_sdd/application/workflow-policy.js";
import { workflowNode, type WorkflowDependencies } from "../workflow-node.js";

export const specificationApprovalNode = ({ mcp, store }: WorkflowDependencies) => workflowNode(store, async (state) => {
  const decision = interrupt<Record<string, unknown>, { approved: boolean; feedback?: string }>({
    kind: "specification_approval", requirementId: state.requirementId,
    artifactId: state.mcpTrace.specificationId, status: state.mcpTrace.specificationStatus,
  });
  if (!decision.approved) {
    const reason = decision.feedback?.trim();
    if (!reason) throw new Error("El rechazo de SPEC requiere feedback.");
    const mcpTrace = await mcp.rejectSpecification(state.mcpTrace, state.projectName, reason);
    return { mcpTrace, stage: "parse_spec", terminalStatus: "running", rejectionReason: reason,
      events: audit(state, "specification_approval", `SPEC v${mcpTrace.specificationVersion ?? 1} rechazada: ${reason}`) };
  }
  return {
    mcpTrace: await mcp.approveSpecification(state.mcpTrace, state.projectName),
    stage: "create_task_plan", terminalStatus: "running",
    events: audit(state, "specification_approval", "Aprobación independiente de SPEC registrada en MCP-SDD."),
  };
});
