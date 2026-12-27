import { audit } from "../../../flow_sdd/application/workflow-policy.js";
import { workflowNode, type WorkflowDependencies } from "../workflow-node.js";

export const createTaskPlanNode = ({ agents, mcp, store }: WorkflowDependencies) => workflowNode(store, async (state) => {
  const session = await agents.launch({
    projectId: state.projectId,
    requirementId: state.requirementId,
    operation: { node: "create_task_plan", goal: state.specMarkdown || state.requirementText },
    phase: "planning",
    workingDirectory: state.worktreePath!,
    prompt: "Lee spec.md y actualiza task_plan.md en la raíz para este requisito con un plan secuencial con tareas, dependencias y gates de verificación. Usa una única tarea vertical para un cambio pequeño. Cada tarea ocupa una línea numerada (1. Título [ruta/relativa.ext]), con el archivo principal que entregará al final entre corchetes, sin otras listas numeradas. Desarrolla detalles, verificaciones y dependencias con viñetas.",
  });
  const plan = await agents.readArtifact(session, "task_plan.md");
  return {
    taskPlanMarkdown: plan,
    mcpTrace: await mcp.createTaskPlan(state.mcpTrace, state.projectName, plan),
    executionTasks: [],
    stage: "task_plan_approval",
    terminalStatus: "awaiting_approval",
    events: audit(state, "create_task_plan", "Plan creado como borrador canónico; pendiente de aprobación independiente."),
  };
});
