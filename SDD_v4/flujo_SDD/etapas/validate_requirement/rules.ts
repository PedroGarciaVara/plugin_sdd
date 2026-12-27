import type { GraphState } from "@sdd-v4/domain";
import { validateRequirementText } from "@sdd-v4/domain";
import { receipt } from "../../validation/validation-nodes.js";

export function validateRequirementNode(state: GraphState): Partial<GraphState> {
  const result = validateRequirementText(state.requirementText);
  return {
    validated: result.valid,
    stage: result.valid ? "specification_approval" : "terminal",
    checks: [...state.checks, receipt(
      state,
      "validate_requirement",
      result.valid ? "Historia y criterio de aceptación verificables." : result.errors.join(" "),
      result.valid,
    )],
    terminalStatus: result.valid ? "running" : "blocked",
  };
}
