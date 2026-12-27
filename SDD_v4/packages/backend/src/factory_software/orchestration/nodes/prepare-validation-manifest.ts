import { audit } from "../../../flow_sdd/application/workflow-policy.js";
import { prepareValidationManifestNode as prepare } from "../../../validation-nodes.js";
import { workflowNode, type WorkflowDependencies } from "../workflow-node.js";

export const prepareValidationManifestNode = ({ store }: WorkflowDependencies) => workflowNode(store, async (state) => {
  const patch = await prepare(state);
  return {
    ...patch,
    events: audit(state, "prepare_validation_manifest", patch.checks?.at(-1)?.summary ?? "Manifest preparado."),
  };
});
