import { audit } from "../../../flow_sdd/application/workflow-policy.js";
import { workflowNode, type WorkflowDependencies } from "../workflow-node.js";

export const createDocumentationNode = ({ agents, store }: WorkflowDependencies) => workflowNode(store, async (state) => {
  if (!state.worktreePath) throw new Error("No hay worktree para documentar.");
  const session = await agents.launch({
    projectId: state.projectId,
    requirementId: state.requirementId,
    phase: "documentation",
    operation: {
      node: "create_documentation",
      goal: `Documentar el cambio del proyecto ${state.projectName}: ${state.requirementText}`,
    },
    workingDirectory: state.worktreePath,
    prompt: buildDocumentationPrompt(state),
  });
  return {
    stage: "verify",
    discoverySessions: [...(state.discoverySessions ?? []), session.id],
    events: audit(state, "create_documentation", "README actualizado por documentation-agent."),
  };
});

export function buildDocumentationPrompt(state: {
  requirementText: string;
  specMarkdown: string;
  taskPlanMarkdown: string;
}): string {
  return [
    "Actualiza README.md para documentar el cambio implementado en este proyecto.",
    "Usa la especificación y el plan de tareas como contexto, y describe solo el comportamiento confirmado por el código.",
    "Incluye instrucciones de uso y verificación pertinentes al cambio cuando correspondan.",
    "No edites código ni afirmes capacidades que no estén implementadas.",
    `Requisito: ${state.requirementText}`,
    `Especificación aprobada:\n${state.specMarkdown.slice(0, 6000)}`,
    `Plan aprobado:\n${state.taskPlanMarkdown.slice(0, 4000)}`,
  ].join("\n\n");
}
