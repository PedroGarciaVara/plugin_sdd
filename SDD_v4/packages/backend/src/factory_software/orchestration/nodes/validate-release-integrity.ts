import { audit } from "../../../flow_sdd/application/workflow-policy.js";
import { validateReleaseIntegrityNode as validate } from "../../../validation-nodes.js";
import { workflowNode, type WorkflowDependencies } from "../workflow-node.js";

export const validateReleaseIntegrityNode = ({ store }: WorkflowDependencies) => workflowNode(store, async (state) => {
  const patch = await validate(state);
  return {
    ...patch,
    events: audit(state, "validate_release_integrity", patch.checks?.at(-1)?.summary ?? "Integridad evaluada."),
  };
});
