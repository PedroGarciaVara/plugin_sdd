import test from "node:test";
import assert from "node:assert/strict";
import { refinementInsights } from "../../SDD_v4/flujo_SDD/application/refinement-insights.js";

test("proposes a regression check only for repeated host verification failures", () => {
  const failure = { attempt:0,tree:"tree",rubric:"host-deterministic",result:"FAIL",disposition:"no_progress" } as const;
  const sample = {id:"r1",attempts:[failure]};
  assert.deepEqual(refinementInsights([sample]),[]);
  const proposals = refinementInsights([sample,{id:"r2",attempts:[failure]},sample]);
  assert.equal(proposals.length,1);
  assert.deepEqual(proposals[0]?.evidenceRefs,["r1:0","r2:0"]);
  assert.equal(proposals[0]?.status,"proposed");
});
