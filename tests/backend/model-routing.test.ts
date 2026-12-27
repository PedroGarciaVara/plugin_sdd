import test from "node:test";
import assert from "node:assert/strict";
import { routeAgentModel } from "../../SDD_v4/SDK_copilot/model-routing.js";
import { DEFAULT_AGENT_PROFILES } from "../../SDD_v4/agent_session/index.js";

test("routing is explicit per phase, with a complexity fallback and the existing profile as default", () => {
  const execution = DEFAULT_AGENT_PROFILES.find(p => p.phase === "execution")!;
  const task = { id:"x",key:"x",title:"x",objective:"Small fix",acceptanceChecks:["passes"],status:"ready" as const };
  assert.deepEqual(routeAgentModel(execution,task,{}),{model:"auto",alternative:"auto",reason:"profile"});
  assert.equal(routeAgentModel(execution,task,{SDD_MODEL_BOUNDED:"fast"}).model,"fast");
  assert.equal(routeAgentModel(execution,undefined,{SDD_MODEL_COMPLEX:"deep"}).model,"deep");
  assert.equal(routeAgentModel(execution,task,{SDD_MODEL_BOUNDED:"fast",SDD_MODEL_EXECUTION:"chosen"}).model,"chosen");
  assert.equal(routeAgentModel(execution,task,{SDD_MODEL_EXECUTION:"invalid model"}).model,"auto");
});
