import { collectDiscoveries } from "../../../discoveries.js";
import { audit } from "../../../flow_sdd/application/workflow-policy.js";
import { workflowNode, type WorkflowDependencies } from "../workflow-node.js";

export const captureImplementationNode = ({ store }: WorkflowDependencies) => workflowNode(store, (state) => ({
  executionTaskIndex: 0,
  stage: "testing",
  events: audit(state, "capture_implementation", collectDiscoveries(store, state, "execution")),
}));
