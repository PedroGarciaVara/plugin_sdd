import { collectDiscoveries } from "../../../discoveries.js";
import { audit } from "../../../flow_sdd/application/workflow-policy.js";
import { workflowNode, type WorkflowDependencies } from "../workflow-node.js";

export const captureTestingNode = ({ store }: WorkflowDependencies) => workflowNode(store, (state) => ({
  executionTaskIndex: 0,
  stage: "verify",
  events: audit(state, "capture_testing", collectDiscoveries(store, state, "testing")),
}));
