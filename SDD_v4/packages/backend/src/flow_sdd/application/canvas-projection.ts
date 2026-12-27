import type { CanvasItem, Requirement } from "@sdd-v4/domain";

export function buildLocalCanvas(requirement: Requirement): CanvasItem[] {
  const items: CanvasItem[] = [{
    description: requirement.text,
    id: requirement.id,
    key: requirement.title,
    title: requirement.title,
    status: requirement.status,
    type: "requirement",
    parentId: null,
    detail: requirement.text,
  }];
  if (!requirement.specMarkdown) return items;
  const specificationId = `${requirement.id}:spec`;
  items.push({
    description: "Especificación generada por requirements-agent",
    id: specificationId,
    key: `SPEC-${requirement.id.slice(-8)}`,
    title: "Especificación",
    status: requirement.mcpTrace.specificationStatus ?? "draft",
    type: "specification",
    parentId: requirement.id,
    detail: requirement.specMarkdown,
  });
  if (!requirement.taskPlanMarkdown) return items;
  const planId = `${requirement.id}:plan`;
  items.push({
    description: "Plan generado por plan-task-agent",
    id: planId,
    key: `PLAN-${requirement.id.slice(-8)}`,
    title: "Plan de tareas",
    status: requirement.mcpTrace.taskPlanStatus ?? "draft",
    type: "task_plan",
    parentId: specificationId,
    detail: requirement.taskPlanMarkdown,
  });
  const taskLines = requirement.taskPlanMarkdown
    .split(/\r?\n/)
    .map((line) => /^\d+\.\s+(.+)/.exec(line)?.[1])
    .filter((line): line is string => Boolean(line));
  for (const [index, title] of taskLines.entries()) {
    const taskId = `${planId}:task-${index + 1}`;
    items.push({
      description: "Tarea derivada del task_plan.md canónico",
      id: taskId,
      key: `T-${String(index + 1).padStart(2, "0")}`,
      title,
      status: taskStatus(requirement),
      type: "task",
      parentId: planId,
      detail: title,
    });
    if (requirement.checks.some((check) =>
      check.node.includes("verify") || check.node.includes("integrity"),
    )) {
      items.push({
        description: "Resultado determinista asociado a la tarea",
        id: `${taskId}:test`,
        key: `TEST-${String(index + 1).padStart(2, "0")}`,
        title: `Verificación ${index + 1}`,
        status: requirement.checks.some((check) => check.conclusion !== "pass")
          ? "failed"
          : "passed",
        type: "test",
        parentId: taskId,
        detail: requirement.checks
          .map((check) => `${check.node}: ${check.conclusion}`)
          .join("\n"),
      });
    }
  }
  return items;
}

function taskStatus(requirement: Requirement): CanvasItem["status"] {
  if (requirement.status === "completed") return "done";
  if (requirement.status === "running" || requirement.status === "awaiting_approval") {
    return "in_progress";
  }
  return "pending";
}
