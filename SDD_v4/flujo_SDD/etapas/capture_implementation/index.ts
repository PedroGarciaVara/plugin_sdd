import { collectDiscoveries } from "../../adapters/discoveries.js";
import { audit } from "../../application/workflow-policy.js";
import { workflowNode, type WorkflowDependencies } from "../../grafo/workflow-node.js";

export const captureImplementationNode = ({ store }: WorkflowDependencies) => workflowNode(store, (state) => ({
  executionTaskIndex: 0,
  stage: "testing",
  events: audit(state, "capture_implementation", collectDiscoveries(store, state, "execution")),
}));
