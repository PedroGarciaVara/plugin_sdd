import test from "node:test";
import assert from "node:assert/strict";
import { ToolTrace } from "../../SDD_v4/agent_session/index.js";

test("preserves tool results across fragments without storing arguments or output", () => {
  const trace = new ToolTrace();
  const start = '{"type":"tool.execution_start","data":{"toolCallId":"call-1","toolName":"shell","arguments":{"command":"secret"}}}';
  const end = '{"type":"tool.execution_complete","data":{"toolCallId":"call-1","success":false,"result":"secret"}}';
  trace.write(Buffer.from(start.slice(0,40)));
  trace.write(Buffer.from(start.slice(40) + "\n" + end));
  trace.finish();
  assert.deepEqual(trace.snapshot(),[{id:"call-1",name:"shell",result:"failed"}]);
});
