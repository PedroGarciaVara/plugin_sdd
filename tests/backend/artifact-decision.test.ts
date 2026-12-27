import assert from "node:assert/strict";
import test from "node:test";
import { LocalMcpTraceability } from "../../SDD_v4/flujo_SDD/adapters/in-memory-traceability.js";

test("SPEC and task-plan rejection creates an explicit next draft version", async () => {
  const mcp = new LocalMcpTraceability();
  let trace = await mcp.registerRequirement();

  trace = await mcp.createSpecification(trace, "project", "SPEC v1");
  assert.equal(trace.specificationVersion, 1);
  trace = await mcp.rejectSpecification(trace, "project", "Falta FR-02");
  assert.equal(trace.specificationStatus, "rejected");
  trace = await mcp.createSpecification(trace, "project", "SPEC v2");
  assert.equal(trace.specificationStatus, "draft");
  assert.equal(trace.specificationVersion, 2);

  trace = await mcp.approveSpecification(trace, "project");
  trace = await mcp.createTaskPlan(trace, "project", "PLAN v1");
  assert.equal(trace.taskPlanVersion, 1);
  trace = await mcp.rejectTaskPlan(trace, "project", "Falta gate");
  trace = await mcp.createTaskPlan(trace, "project", "PLAN v2");
  assert.equal(trace.taskPlanStatus, "draft");
  assert.equal(trace.taskPlanVersion, 1);
  assert.equal(trace.taskPlanRevision, 2);

  assert.deepEqual(
    trace.artifactHistory?.map(item => `${item.artifact}:${item.version}:${item.status}`),
    [
      "specification:1:draft",
      "specification:1:rejected",
      "specification:2:draft",
      "specification:2:approved",
      "task_plan:1:draft",
      "task_plan:1:rejected",
      "task_plan:2:draft",
    ],
  );
});
