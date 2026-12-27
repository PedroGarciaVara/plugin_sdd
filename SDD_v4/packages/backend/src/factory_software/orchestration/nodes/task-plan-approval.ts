import { interrupt } from "@langchain/langgraph";
import { audit } from "../../../flow_sdd/application/workflow-policy.js";
import { workflowNode, type WorkflowDependencies } from "../workflow-node.js";

export const taskPlanApprovalNode = ({ mcp, store }: WorkflowDependencies) => workflowNode(store, async (state) => {
  const decision = interrupt<Record<string, unknown>, { approved: boolean; feedback?: string }>({
    kind: "task_plan_approval", requirementId: state.requirementId,
    artifactId: state.mcpTrace.taskPlanId, status: state.mcpTrace.taskPlanStatus,
  });
  if (!decision.approved) {
    const reason = decision.feedback?.trim();
    if (!reason) throw new Error("El rechazo del task plan requiere feedback.");
    return {
      mcpTrace: await mcp.rejectTaskPlan(state.mcpTrace, state.projectName, reason),
      executionTasks: [], stage: "create_task_plan", terminalStatus: "running", rejectionReason: reason,
      events: audit(state, "task_plan_approval", `Plan rechazado: ${reason}`),
    };
  }
  const mcpTrace = await mcp.approveTaskPlan(state.mcpTrace, state.projectName);
  const executionTasks = await mcp.materializeTasks(mcpTrace, state.projectName, state.taskPlanMarkdown);
  if (!executionTasks.length) throw new Error("Plan sin tareas ejecutables. Se esperan líneas numeradas, por ejemplo 1. Título.");
  return {
    mcpTrace, executionTasks, executionTaskIndex: 0,
    stage: "prepare_validation_manifest", terminalStatus: "running",
    events: audit(state, "task_plan_approval", "Aprobación independiente del plan registrada y tareas materializadas."),
  };
});
