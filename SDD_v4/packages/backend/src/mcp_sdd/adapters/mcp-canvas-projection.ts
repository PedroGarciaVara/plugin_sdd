import type { CanvasItem } from "@sdd-v4/domain";
import type { McpTrace } from "../ports/traceability.js";
import { textId } from "./mcp-envelope.js";
import type { PostgresArtifactRepository } from "./postgres-artifact-repository.js";

export async function projectMcpCanvas(
  artifacts: PostgresArtifactRepository,
  trace: McpTrace,
  projectName: string,
): Promise<CanvasItem[]> {
  const data = await artifacts.listCanvasEntities(projectName, trace.changeId);
  const items: CanvasItem[] = [];
  for (const requirement of data.requirements) {
    const requirementId = textId(requirement, ["requirement_id", "artifact_id", "id"]);
    if (!requirementId) continue;
    items.push(canvasItem(requirement, "requirement", requirementId, null));
    const specifications = data.specifications.filter((specification) => {
      const metadata = specification.metadata_json;
      const requirementIds = metadata && typeof metadata === "object"
        ? (metadata as Record<string, unknown>).requirement_ids : undefined;
      return Array.isArray(requirementIds) && requirementIds.map(String).includes(requirementId);
    });
    for (const specification of specifications) {
      const specificationId = textId(specification, ["specification_id", "artifact_id", "id"]);
      if (!specificationId) continue;
      items.push(canvasItem(specification, "specification", specificationId, requirementId));
      const plans = data.taskPlans.filter((plan) => plan.specification_id === specificationId);
      for (const plan of plans) {
        const planId = textId(plan, ["task_plan_id", "artifact_id", "id"]);
        if (!planId) continue;
        items.push(canvasItem(plan, "task_plan", planId, specificationId));
      }
      const tasks = data.tasks.filter((task) => task.specification_id === specificationId);
      for (const task of tasks) {
        const taskId = textId(task, ["task_id", "artifact_id", "id"]);
        if (!taskId) continue;
        items.push(canvasItem(task, "task", taskId, specificationId));
        const tests = data.tests.filter((test) => test.task_id === taskId);
        for (const [index, test] of tests.entries()) {
          const testId = textId(test, ["test_revision_id", "artifact_id", "id"])
            ?? `${taskId}:test-${index + 1}`;
          items.push(canvasItem(test, "test", testId, taskId));
        }
      }
    }
  }
  return items;
}

function canvasItem(
  row: Record<string, unknown>,
  type: CanvasItem["type"],
  id: string,
  parentId: string | null,
): CanvasItem {
  return {
    id,
    parentId,
    type,
    key: String(row.requirement_key ?? row.spec_key ?? row.plan_key ?? row.task_key ?? id.slice(0, 8)),
    title: String(row.title ?? row.name ?? id),
    description: String(row.description ?? row.objective ?? type),
    status: String(row.status ?? row.approval_status ?? "unknown"),
    detail: typeof row.summary === "string" ? row.summary : JSON.stringify(row, null, 2),
  };
}
