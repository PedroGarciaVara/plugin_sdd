import { audit } from "../../../flow_sdd/application/workflow-policy.js";
import { validateRequirementNode as validate } from "../../../validation-nodes.js";
import { workflowNode, type WorkflowDependencies } from "../workflow-node.js";

export const validateRequirementNode = ({ store }: WorkflowDependencies) => workflowNode(store, (state) => {
  const patch = validate(state);
  const checks = patch.checks ?? state.checks;
  return {
    ...patch,
    ...(patch.stage === "specification_approval"
      ? { stage: "specification_approval" as const, terminalStatus: "awaiting_approval" as const }
      : {}),
    events: audit(state, "validate_requirement", checks.at(-1)?.summary ?? "Validación finalizada."),
  };
});
