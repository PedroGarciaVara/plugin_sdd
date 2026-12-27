import assert from "node:assert/strict";
import { test } from "node:test";
import { parseRefinementResult } from "../../SDD_v4/agent_session/adapters/refinement/python-bridge.js";

test("refinement parser rejects invalid JSON", () => {
  assert.throws(() => parseRefinementResult("not json"), /Python refinement failed/);
});

test("refinement parser rejects an invalid status", () => {
  assert.throws(
    () => parseRefinementResult(JSON.stringify({ status: "unknown", reason: "x", session_ids: [] })),
    /Python refinement failed/,
  );
});

test("only recoverable registration failures can request a retry", () => {
  const retry = { status: "retry", reason: "registration_unavailable", session_ids: [] };
  assert.deepEqual(parseRefinementResult(JSON.stringify(retry)), retry);
  assert.throws(() => parseRefinementResult(JSON.stringify({ ...retry, reason: "gate_failed" })));
});

test("refinement parser accepts a valid response", () => {
  const expected = {
    status: "waiting",
    reason: "Need clarification",
    question_id: "q-1",
    session_ids: ["s-1"],
    spec: "spec",
    task_text: "task",
    acceptance_checks: ["check"],
  } as const;
  assert.deepEqual(parseRefinementResult(JSON.stringify(expected)), expected);
});

test("the refinement timeline accepts typed observations and rejects malformed display data", () => {
  const step = {
    attempt:1, iteration:1, session:"s", turns:2, duration:12, parsed:true, gate:true,
    version:2, revision:1, findings:["F-7"], decision:"pending", question:"q",
    addition:"Definir duplicados", summary:"Entrega",
  };
  const parse = (patch: object) => parseRefinementResult(JSON.stringify({
    status:"waiting", reason:"mcp_approval_required", session_ids:["s"], question_id:"q",
    timeline:[{...step,...patch}],
  }));
  assert.deepEqual(parse({}).timeline,[step]);
  for (const patch of [{findings:[{}]}, {decision:"closed"}, {version:"2"}, {gate:1}]) {
    assert.throws(() => parse(patch), /Python refinement failed/);
  }
});
