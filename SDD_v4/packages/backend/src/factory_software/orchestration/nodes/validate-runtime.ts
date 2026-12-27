import { audit } from "../../../flow_sdd/application/workflow-policy.js";
import { validateRuntimeNode as validate } from "../../../validation-nodes.js";
import { workflowNode, type WorkflowDependencies } from "../workflow-node.js";

export const validateRuntimeNode = ({ store }: WorkflowDependencies) => workflowNode(store, async (state) => ({
  ...await validate(state),
  events: audit(state, "validate_runtime", "Nodo de preflight local ejecutado."),
}));
