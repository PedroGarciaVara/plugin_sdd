import { recordArtifactDecision } from "../application/artifact-lifecycle-policy.js";
import type { McpTrace } from "../ports/traceability.js";
import { artifactId } from "./mcp-envelope.js";
import type { PostgresArtifactRepository } from "./postgres-artifact-repository.js";
import type { PostgresRequirementApprovalRepository } from "./postgres-requirement-approval-repository.js";

type ProjectInput = { name: string; workspaceRoot: string };
type RequirementInput = { id: string; title: string; text: string };

export async function registerMcpRequirement(
  artifacts: PostgresArtifactRepository,
  project: ProjectInput,
  requirement: RequirementInput,
): Promise<McpTrace> {
  const change = await artifacts.createChange({
    projectName: project.name,
    changeKey: `CH-${requirement.id}`,
    title: requirement.title,
    objective: requirement.text,
    idempotencyKey: `change-${requirement.id}`,
  });
  const changeId = typeof change.change_id === "string" ? change.change_id : "";
  const projectId = typeof change.project_id === "string" ? change.project_id : "";
  if (!changeId || !projectId) throw new Error("MCP-SDD no creó el cambio SDD.");
  const created = await artifacts.createRequirement({
    projectName: project.name,
    changeId,
    requirementKey: `FR-${requirement.id}`,
    title: requirement.title,
    description: requirement.text,
    idempotencyKey: `requirement-${requirement.id}`,
  });
  const metadata = created.metadata && typeof created.metadata === "object"
    ? created.metadata as Record<string, unknown>
    : {};
  return {
    projectId,
    changeId,
    requirementId: artifactId(created, "requirement"),
    specificationId: null,
    taskPlanId: null,
    requirementStatus: String(metadata.status ?? "draft"),
    requirementApprovalEventId: null,
    specificationStatus: null,
    taskPlanStatus: null,
  };
}

export async function approveMcpRequirements(
  approvals: PostgresRequirementApprovalRepository,
  trace: McpTrace,
  projectName: string,
): Promise<McpTrace> {
  if (trace.requirementApprovalEventId) return { ...trace, requirementStatus: "approved" };
  const snapshot = await approvals.snapshot(projectName, trace.changeId) as {
    approval_status?: "approved" | "pending";
    requirements: Array<{ requirement_id: string; version: number }>;
  };
  if (snapshot.approval_status === "approved") {
    return { ...trace, requirementApprovalEventId: null, requirementStatus: "approved" };
  }
  const approval = await approvals.approve(projectName, trace.changeId,
    Object.fromEntries(
      snapshot.requirements.map((requirement) =>
        [requirement.requirement_id, requirement.version]
      ),
    ));
  return {
    ...trace,
    requirementApprovalEventId: approval.event_id,
    requirementStatus: "approved",
  };
}

export async function createMcpSpecification(
  artifacts: PostgresArtifactRepository,
  trace: McpTrace,
  projectName: string,
  text: string,
): Promise<McpTrace> {
  if (trace.specificationId && trace.specificationStatus === "approved") return trace;
  const revision = (trace.specificationVersion ?? 0)
    + (trace.specificationStatus === "rejected" ? 1 : 0);
  const created = trace.specificationId && trace.specificationStatus === "rejected"
    ? await artifacts.reviseSpecification({
        projectName,
        changeId: trace.changeId,
        specificationId: trace.specificationId,
        expectedVersion: trace.specificationVersion ?? 1,
        textMarkdown: text,
        metadata: { source: "sdd-v4-agentic", schema_version: 1, revision },
        idempotencyKey: `revision-specification-${trace.specificationId}-${revision}`,
      })
    : await artifacts.createSpecification({
        projectName,
        changeId: trace.changeId,
        specKey: `SPEC-${trace.requirementId}`,
        title: `Especificación ${trace.requirementId}`,
        requirementIds: [trace.requirementId],
        textMarkdown: text,
        metadata: { source: "sdd-v4-agentic", schema_version: 1 },
        idempotencyKey: `specification-${trace.requirementId}`,
      });
  const specificationId = artifactId(created, "specification");
  const nextVersion = typeof created.current_version === "number"
    ? created.current_version
    : trace.specificationVersion ?? 1;
  return {
    ...trace,
    specificationId,
    specificationStatus: "draft",
    specificationVersion: nextVersion,
    specificationRevision: nextVersion,
    artifactHistory: [...(trace.artifactHistory ?? []), {
      artifact: "specification",
      version: nextVersion,
      status: "draft",
      at: new Date().toISOString(),
    }],
  };
}

export async function approveMcpSpecification(
  artifacts: PostgresArtifactRepository,
  trace: McpTrace,
  projectName: string,
): Promise<McpTrace> {
  if (trace.specificationStatus === "approved") return trace;
  if (!trace.specificationId) throw new Error("La SPEC canónica es obligatoria para aprobarla.");
  const approved = await artifacts.approveSpecification({
    projectName,
    changeId: trace.changeId,
    specificationId: trace.specificationId,
    expectedVersion: trace.specificationVersion ?? 1,
    idempotencyKey: `approve-specification-${trace.specificationId}`,
  });
  if (approved.ok !== true) throw new Error(typeof approved.message === "string" ? approved.message : "MCP-SDD rechazó la especificación.");
  return recordArtifactDecision(trace, "specification", "approved");
}

export function rejectMcpSpecification(
  trace: McpTrace,
  reason: string,
): McpTrace {
  if (!trace.specificationId || trace.specificationStatus !== "draft") {
    throw new Error("Solo se puede rechazar una SPEC en borrador.");
  }
  return recordArtifactDecision(trace, "specification", "rejected", reason);
}

export async function createMcpTaskPlan(
  artifacts: PostgresArtifactRepository,
  trace: McpTrace,
  projectName: string,
  text: string,
): Promise<McpTrace> {
  if (trace.taskPlanId && trace.taskPlanStatus === "approved") return trace;
  if (!trace.specificationId || trace.specificationStatus !== "approved") {
    throw new Error("La SPEC canónica aprobada es obligatoria antes del task plan.");
  }
  const revision = (trace.taskPlanRevision ?? 0) + 1;
  const created = await artifacts.createTaskPlan({
    projectName,
    changeId: trace.changeId,
    specificationId: trace.specificationId,
    planKey: revision === 1
      ? `PLAN-${trace.requirementId}`
      : `PLAN-${trace.requirementId}-R${revision}`,
    title: `Plan ${trace.requirementId} · revisión ${revision}`,
    objective: text,
    idempotencyKey: `task-plan-${trace.requirementId}-r${revision}`,
  });
  const nextVersion = typeof created.current_version === "number"
    ? created.current_version
    : trace.taskPlanVersion ?? 1;
  return {
    ...trace,
    taskPlanId: artifactId(created, "task_plan"),
    taskPlanStatus: "draft",
    taskPlanVersion: nextVersion,
    taskPlanRevision: revision,
    artifactHistory: [...(trace.artifactHistory ?? []), {
      artifact: "task_plan",
      version: revision,
      status: "draft",
      at: new Date().toISOString(),
    }],
  };
}

export async function approveMcpTaskPlan(
  artifacts: PostgresArtifactRepository,
  trace: McpTrace,
  projectName: string,
): Promise<McpTrace> {
  if (trace.taskPlanStatus === "approved") return trace;
  if (!trace.taskPlanId) throw new Error("El task plan canónico es obligatorio para aprobarlo.");
  const approved = await artifacts.approveTaskPlan({
    projectName,
    changeId: trace.changeId,
    taskPlanId: trace.taskPlanId,
    expectedVersion: trace.taskPlanVersion ?? 1,
    idempotencyKey: `approve-task-plan-${trace.taskPlanId}`,
  });
  if (approved.ok !== true) throw new Error(typeof approved.message === "string" ? approved.message : "MCP-SDD rechazó el task plan.");
  return recordArtifactDecision(trace, "task_plan", "approved");
}

export function rejectMcpTaskPlan(trace: McpTrace, reason: string): McpTrace {
  if (!trace.taskPlanId || trace.taskPlanStatus !== "draft") {
    throw new Error("Solo se puede rechazar un task plan en borrador.");
  }
  return recordArtifactDecision(trace, "task_plan", "rejected", reason);
}
