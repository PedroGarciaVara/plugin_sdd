import type { GraphState } from "@sdd-v4/domain";
import { receipt } from "../../validation/validation-nodes.js";

export function verifyDeterministicNode(
  state: GraphState,
  passed: boolean,
  summary: string,
): Partial<GraphState> {
  const retryable = !passed && state.attempt < state.maxRetries;
  return {
    stage: passed ? "validate_release_integrity" : retryable ? "implement" : "terminal",
    attempt: state.attempt,
    checks: [...state.checks, receipt(
      state,
      "verify_deterministic",
      summary + " (check determinista host-owned de SDD v4).",
      passed,
    )],
    terminalStatus: retryable || passed ? "running" : "blocked",
  };
}
