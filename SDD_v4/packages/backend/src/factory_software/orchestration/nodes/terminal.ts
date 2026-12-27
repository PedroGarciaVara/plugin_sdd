import { audit } from "../../../flow_sdd/application/workflow-policy.js";
import { workflowNode, type WorkflowDependencies } from "../workflow-node.js";

export const terminalNode = ({ store }: WorkflowDependencies) => workflowNode(store, (state) => ({
  stage: "terminal",
  terminalStatus: state.terminalStatus === "completed" ? "completed" : "blocked",
  events: audit(state, "terminal", "El flujo alcanzó un estado terminal."),
}));
