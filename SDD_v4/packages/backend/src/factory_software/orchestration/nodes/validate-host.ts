import { audit } from "../../../flow_sdd/application/workflow-policy.js";
import { validateHostNode as validate } from "../../../validation-nodes.js";
import { workflowNode, type WorkflowDependencies } from "../workflow-node.js";

export const validateHostNode = ({ store }: WorkflowDependencies) => workflowNode(store, async (state) => ({
  ...await validate(state),
  events: audit(state, "validate_host", "Capacidades locales verificadas."),
}));
