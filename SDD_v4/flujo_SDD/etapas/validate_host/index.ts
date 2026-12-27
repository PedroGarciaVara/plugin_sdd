import { audit } from "../../application/workflow-policy.js";
import { validateHostNode as validate } from "./rules.js";
import { workflowNode, type WorkflowDependencies } from "../../grafo/workflow-node.js";

export const validateHostNode = ({ store }: WorkflowDependencies) => workflowNode(store, async (state) => ({
  ...await validate(state),
  events: audit(state, "validate_host", "Capacidades locales verificadas."),
}));
