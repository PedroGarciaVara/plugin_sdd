import { audit } from "../../application/workflow-policy.js";
import { validateRuntimeNode as validate } from "./rules.js";
import { workflowNode, type WorkflowDependencies } from "../../grafo/workflow-node.js";

export const validateRuntimeNode = ({ store }: WorkflowDependencies) => workflowNode(store, async (state) => ({
  ...await validate(state),
  events: audit(state, "validate_runtime", "Nodo de preflight local ejecutado."),
}));
