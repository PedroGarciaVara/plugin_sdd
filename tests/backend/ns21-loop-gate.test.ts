import assert from "node:assert/strict";
import test from "node:test";
import type { GraphState } from "@sdd-v4/domain";
import { verifyDeterministicNode } from "../../SDD_v4/flujo_SDD/etapas/verify/rules.js";

function state(attempt: number, maxRetries: number): GraphState {
  return { attempt, maxRetries, checks: [], terminalStatus: "running" } as unknown as GraphState;
}

test("NS-21: failed outcomes retry only within budget and exhaustion blocks closure", () => {
  const firstFailure = verifyDeterministicNode(state(0, 2), false, "test failed");
  assert.equal(firstFailure.stage, "implement");
  assert.equal(firstFailure.terminalStatus, "running");
  assert.equal(firstFailure.checks?.at(-1)?.conclusion, "blocked");

  const exhausted = verifyDeterministicNode(state(2, 2), false, "no progress");
  assert.equal(exhausted.stage, "terminal");
  assert.equal(exhausted.terminalStatus, "blocked");

  const passed = verifyDeterministicNode(state(0, 2), true, "checks passed");
  assert.equal(passed.stage, "validate_release_integrity");
  assert.equal(passed.terminalStatus, "running");
});
