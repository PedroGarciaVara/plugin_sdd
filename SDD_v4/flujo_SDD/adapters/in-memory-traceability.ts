import { randomUUID } from "node:crypto";
import type { CanvasItem, ExecutionTask } from "@sdd-v4/domain";
import type {
  McpTrace,
  McpTraceabilityPort,
  ProjectMcpIdentity,
} from "../ports/traceability.js";

export class LocalMcpTraceability implements McpTraceabilityPort {
  readonly mode = "test" as const;
  readonly hostApprovalReady = true;

  async health() {
    return {
      healthy: true,
      project: "test-authoritative-project",
      tools: [
        "register_project", "create_change", "create_requirement",
        "create_specification", "update_specification", "create_task_plan",
      ],
      detail: "MCP-SDD adapter de prueba.",
    };
  }

  configureHostDatabase(): void {}

  async testHostDatabase() {
    return { user: "mcp_sdd_host", database: "mcp_sdd" };
  }

  clearHostDatabase(): void {}
  async archiveProject(): Promise<void> {}

  async registerProject(): Promise<ProjectMcpIdentity> {
    return { projectId: randomUUID(), status: "active", version: 1 };
  }

  async registerRequirement(): Promise<McpTrace> {
    return {
      projectId: randomUUID(),
      changeId: randomUUID(),
      requirementId: randomUUID(),
      specificationId: null,
      taskPlanId: null,
      requirementStatus: "draft",
      requirementApprovalEventId: null,
      specificationStatus: null,
      taskPlanStatus: null,
    };
  }

  async createSpecification(trace: McpTrace): Promise<McpTrace> {
    const version = trace.specificationVersion
      ? trace.specificationVersion + (trace.specificationStatus === "rejected" ? 1 : 0)
      : 1;
    return {
      ...trace,
      specificationId: trace.specificationId ?? randomUUID(),
      specificationStatus: "draft",
      specificationVersion: version,
      specificationRevision: version,
      artifactHistory: [...(trace.artifactHistory ?? []), {
        artifact: "specification", version, status: "draft", at: new Date().toISOString(),
      }],
    };
  }

  approveSpecification(trace: McpTrace): Promise<McpTrace> {
    return Promise.resolve(recordDecision(trace, "specification", "approved"));
  }

  rejectSpecification(trace: McpTrace, _projectName: string, reason: string): Promise<McpTrace> {
    return Promise.resolve(recordDecision(trace, "specification", "rejected", reason));
  }

  approveRequirements(trace: McpTrace): Promise<McpTrace> {
    return Promise.resolve({
      ...trace,
      requirementApprovalEventId: randomUUID(),
      requirementStatus: "approved",
    });
  }

  async createTaskPlan(trace: McpTrace): Promise<McpTrace> {
    const revision = (trace.taskPlanRevision ?? 0) + 1;
    return {
      ...trace,
      taskPlanId: trace.taskPlanId ?? randomUUID(),
      taskPlanStatus: "draft",
      taskPlanVersion: 1,
      taskPlanRevision: revision,
      artifactHistory: [...(trace.artifactHistory ?? []), {
        artifact: "task_plan", version: revision, status: "draft", at: new Date().toISOString(),
      }],
    };
  }

  approveTaskPlan(trace: McpTrace): Promise<McpTrace> {
    return Promise.resolve(recordDecision(trace, "task_plan", "approved"));
  }

  rejectTaskPlan(trace: McpTrace, _projectName: string, reason: string): Promise<McpTrace> {
    return Promise.resolve(recordDecision(trace, "task_plan", "rejected", reason));
  }

  async getChangeContext(trace: McpTrace) {
    return { project_id: trace.projectId, change_id: trace.changeId, source: "test-mcp" };
  }

  async getCanvas(): Promise<CanvasItem[]> {
    return [];
  }

  async synchronizeCompletedChange(trace: McpTrace) {
    return trace;
  }

  async materializeTasks(_trace: McpTrace, _projectName: string, markdown: string): Promise<ExecutionTask[]> {
    return markdown
      .split(/\r?\n/)
      .map((line) => /^\d+\.\s+(.+)/.exec(line)?.[1])
      .filter((line): line is string => Boolean(line))
      .map((title, index) => ({
        id: randomUUID(),
        key: `T-${String(index + 1).padStart(2, "0")}`,
        title,
        objective: title,
        acceptanceChecks: [`Verificar ${title}`],
        status: "ready",
      }));
  }

  async acceptFinalValidation(trace: McpTrace) {
    return trace;
  }

  async close(): Promise<void> {}
}

function recordDecision(
  trace: McpTrace,
  artifact: "specification" | "task_plan",
  status: "approved" | "rejected",
  reason?: string,
): McpTrace {
  const version = artifact === "specification"
    ? trace.specificationRevision ?? trace.specificationVersion ?? 1
    : trace.taskPlanRevision ?? 1;
  return {
    ...trace,
    ...(artifact === "specification" ? { specificationStatus: status } : { taskPlanStatus: status }),
    artifactHistory: [...(trace.artifactHistory ?? []), {
      artifact, version, status, at: new Date().toISOString(), ...(reason ? { reason } : {}),
    }],
  };
}
