import assert from "node:assert/strict";
import test from "node:test";
import type { GraphState } from "@sdd-v4/domain";
import { verifyDeterministicNode } from "../src/validation-nodes.js";

test("deterministic exhaustion blocks instead of requesting approval", () => {
  const state = {
    attempt: 2,
    maxRetries: 2,
    checks: [],
  } as unknown as GraphState;
  const patch = verifyDeterministicNode(state, false, "fallo reproducible");
  assert.equal(patch.stage, "terminal");
  assert.equal(patch.terminalStatus, "blocked");
  assert.equal(patch.checks?.at(-1)?.conclusion, "blocked");
});

test("passing checks route to integrity validation", () => {
  const state = { attempt: 1, maxRetries: 2, checks: [] } as unknown as GraphState;
  const patch = verifyDeterministicNode(state, true, "tests pass");
  assert.equal(patch.stage, "validate_release_integrity");
  assert.equal(patch.terminalStatus, "running");
});
