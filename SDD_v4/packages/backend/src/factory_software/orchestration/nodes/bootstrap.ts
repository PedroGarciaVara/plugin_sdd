import { audit } from "../../../flow_sdd/application/workflow-policy.js";
import { workflowNode, type WorkflowDependencies } from "../workflow-node.js";

export const bootstrapNode = ({ store }: WorkflowDependencies) => workflowNode(store, (state) => ({
  stage: "validate_runtime",
  events: audit(state, "bootstrap", "Proyecto vinculado y checkpoint creado."),
}));
