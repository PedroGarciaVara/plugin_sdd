import { audit } from "../../../flow_sdd/application/workflow-policy.js";
import { workflowNode, type WorkflowDependencies } from "../workflow-node.js";

export const reviewScopeNode = ({ store }: WorkflowDependencies) => workflowNode(store, (state) => {
  const current = store.getRequirement(state.requirementId);
  const parent = current?.parentId ? store.getRequirement(current.parentId) : undefined;
  if (current?.parentId && (!parent || parent.projectId !== state.projectId)) {
    throw new Error("No se pudo verificar el requisito de origen.");
  }
  const scopeContext = parent
    ? `Origen: ${parent.title} (${parent.status}). Contexto previo: ${parent.text.slice(0, 4000)}\nComprueba qué existe en el repositorio. Describe el cambio incremental y las regresiones a evitar. No des por implementado lo pendiente.`
    : "Identifica el comportamiento actual, el cambio solicitado y sus criterios de aceptación.";
  return {
    scopeContext,
    stage: "parse_spec",
    events: audit(state, "review_scope", parent ? `Incremento sobre ${parent.id} · ${parent.status}` : "Requisito independiente."),
  };
});
