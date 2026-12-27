import type { CanvasItem, ExecutionTask, GraphState } from "@sdd-v4/domain";

export type McpTrace = {
  projectId: string;
  changeId: string;
  requirementId: string;
  specificationId: string | null;
  taskPlanId: string | null;
  requirementStatus: string;
  requirementApprovalEventId: string | null;
  specificationStatus: string | null;
  taskPlanStatus: string | null;
  specificationVersion?: number;
  taskPlanVersion?: number;
  specificationRevision?: number;
  taskPlanRevision?: number;
  gitCommit?: string;
  reviews?: Record<string,string>;
  executionRunId?: string;
  archiveId?: string;
  artifactHistory?: Array<{
    artifact: "specification" | "task_plan";
    version: number;
    status: "draft" | "approved" | "rejected";
    at: string;
    reason?: string;
  }>;
};

export type ProjectMcpIdentity = {
  projectId: string;
  status: string;
  version: number;
};

export interface McpTraceabilityPort {
  readonly mode: "mcp-sdd" | "test";
  readonly hostApprovalReady: boolean;
  checkClosure?(state: GraphState): Promise<void>;
  health(): Promise<{ healthy: boolean; project: string | null; tools: string[]; detail: string }>;
  configureHostDatabase(url: string): void;
  testHostDatabase(url: string): Promise<{ user: string; database: string }>;
  clearHostDatabase(): void;
  registerProject(name: string, localPath: string): Promise<ProjectMcpIdentity>;
  archiveProject(id: string, name: string, localPath: string): Promise<void>;
  registerRequirement(project: { name: string; workspaceRoot: string }, requirement: {
    id: string;
    title: string;
    text: string;
  }): Promise<McpTrace>;
  approveRequirements(trace: McpTrace, projectName: string): Promise<McpTrace>;
  createSpecification(trace: McpTrace, projectName: string, text: string): Promise<McpTrace>;
  approveSpecification(trace: McpTrace, projectName: string): Promise<McpTrace>;
  rejectSpecification(trace: McpTrace, projectName: string, reason: string): Promise<McpTrace>;
  createTaskPlan(trace: McpTrace, projectName: string, text: string): Promise<McpTrace>;
  approveTaskPlan(trace: McpTrace, projectName: string): Promise<McpTrace>;
  rejectTaskPlan(trace: McpTrace, projectName: string, reason: string): Promise<McpTrace>;
  getChangeContext(trace: McpTrace, projectName: string): Promise<Record<string, unknown>>;
  getCanvas(trace: McpTrace, projectName: string): Promise<CanvasItem[]>;
  synchronizeCompletedChange(
    trace: McpTrace,
    projectName: string,
    taskPlanMarkdown: string,
    verificationSummary: string,
    authors: Record<string, string>,
  ): Promise<McpTrace>;
  acceptFinalValidation(trace: McpTrace, projectName: string): Promise<McpTrace>;
  materializeTasks(trace: McpTrace, projectName: string, taskPlanMarkdown: string): Promise<ExecutionTask[]>;
  close(): Promise<void>;
}
