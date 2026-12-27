import type { CanvasItem, ExecutionTask, GraphState } from "@sdd-v4/domain";
import type {
  McpTrace,
  McpTraceabilityPort,
  ProjectMcpIdentity,
} from "../ports/traceability.js";
import {
  approveMcpRequirements,
  approveMcpSpecification,
  approveMcpTaskPlan,
  createMcpSpecification,
  createMcpTaskPlan,
  registerMcpRequirement,
  rejectMcpSpecification,
  rejectMcpTaskPlan,
} from "./mcp-artifact-lifecycle.js";
import { projectMcpCanvas } from "./mcp-canvas-projection.js";
import { archiveMcpProject, registerMcpProject } from "./mcp-project.js";
import { McpSddHostBridge, type McpSddHostBridgeConfiguration } from "./mcp-sdd-host-bridge.js";
import { PostgresArtifactRepository } from "./postgres-artifact-repository.js";
import { PostgresProjectRepository } from "./postgres-project-repository.js";
import { PostgresRequirementApprovalRepository } from "./postgres-requirement-approval-repository.js";
import {
  acceptMcpFinalValidation,
  materializeMcpTasks,
  synchronizeMcpCompletion,
} from "./mcp-verification.js";

export type { McpTrace, McpTraceabilityPort, ProjectMcpIdentity }
  from "../ports/traceability.js";

const missingDatabase = "Configura PostgreSQL con npm run database:configure desde SDD_v4 y reinicia la aplicación.";

export class McpSddTraceability implements McpTraceabilityPort {
  readonly mode = "mcp-sdd" as const;
  private readonly transport: McpSddHostBridge;
  private readonly repositories?: {
    projects: PostgresProjectRepository;
    artifacts: PostgresArtifactRepository;
  };

  private get projects() {
    if (!this.repositories) throw new Error(missingDatabase);
    return this.repositories.projects;
  }

  private get artifacts() {
    if (!this.repositories) throw new Error(missingDatabase);
    return this.repositories.artifacts;
  }

  constructor(configuration: McpSddHostBridgeConfiguration) {
    this.transport = new McpSddHostBridge(configuration);
    if (configuration.databaseUrl) {
      this.repositories = {
        projects: new PostgresProjectRepository(configuration.databaseUrl),
        artifacts: new PostgresArtifactRepository(configuration.databaseUrl),
      };
    }
  }

  get hostApprovalReady(): boolean {
    return !!this.repositories && this.transport.hostDatabaseUrl.length > 0;
  }

  get refinementHostDatabaseUrl(): string { return this.transport.hostDatabaseUrl; }

  async checkClosure(state: GraphState): Promise<void> {
    await this.transport.hostDecision("check_closure", {
      change_id: state.mcpTrace.changeId,
      project_name: state.projectName,
      requirement_id: state.requirementId,
      worktree: state.worktreePath,
      branch: state.branch,
      reviews: state.refinement ? state.mcpTrace.reviews ?? {} : undefined,
    });
  }

  async health() {
    if (!this.repositories) {
      return { healthy: false, project: null, tools: [], detail: missingDatabase };
    }
    return this.projects.health();
  }

  configureHostDatabase(url: string): void {
    this.transport.configureHostDatabase(url);
  }

  clearHostDatabase(): void {
    this.transport.clearHostDatabase();
  }

  async testHostDatabase(url: string): Promise<{ user: string; database: string }> {
    this.configureHostDatabase(url);
    const host = new PostgresRequirementApprovalRepository(this.transport.hostDatabaseUrl);
    const response = await host.health().finally(() => host.close());
    if (response.user !== "mcp_sdd_host" || response.database !== "mcp_sdd") {
      throw new Error("La conexión llegó a un rol o base incorrectos; usa mcp_sdd_host y mcp_sdd.");
    }
    return { user: String(response.user), database: String(response.database) };
  }

  registerProject(name: string, localPath: string): Promise<ProjectMcpIdentity> {
    return registerMcpProject(this.projects, name, localPath);
  }

  archiveProject(id: string, name: string, root: string): Promise<void> {
    if (!this.hostApprovalReady) throw new Error("Configura el rol host de MCP-SDD para dar de baja proyectos.");
    const host = new PostgresRequirementApprovalRepository(this.transport.hostDatabaseUrl);
    return archiveMcpProject(host, true, id, name, root).finally(() => host.close());
  }

  registerRequirement(
    project: { name: string; workspaceRoot: string },
    requirement: { id: string; title: string; text: string },
  ): Promise<McpTrace> {
    return registerMcpRequirement(this.artifacts, project, requirement);
  }

  approveRequirements(trace: McpTrace, projectName: string): Promise<McpTrace> {
    if (!this.hostApprovalReady) throw new Error("Configura el rol host de MCP-SDD para aprobar requisitos.");
    const approvals = new PostgresRequirementApprovalRepository(this.transport.hostDatabaseUrl);
    return approveMcpRequirements(approvals, trace, projectName).finally(() => approvals.close());
  }

  createSpecification(trace: McpTrace, projectName: string, text: string): Promise<McpTrace> {
    return createMcpSpecification(this.artifacts, trace, projectName, text);
  }

  approveSpecification(trace: McpTrace, projectName: string): Promise<McpTrace> {
    return approveMcpSpecification(this.artifacts, trace, projectName);
  }

  async rejectSpecification(
    trace: McpTrace,
    _projectName: string,
    reason: string,
  ): Promise<McpTrace> {
    return rejectMcpSpecification(trace, reason);
  }

  createTaskPlan(trace: McpTrace, projectName: string, text: string): Promise<McpTrace> {
    return createMcpTaskPlan(this.artifacts, trace, projectName, text);
  }

  approveTaskPlan(trace: McpTrace, projectName: string): Promise<McpTrace> {
    return approveMcpTaskPlan(this.artifacts, trace, projectName);
  }

  async rejectTaskPlan(
    trace: McpTrace,
    _projectName: string,
    reason: string,
  ): Promise<McpTrace> {
    return rejectMcpTaskPlan(trace, reason);
  }

  async getChangeContext(
    trace: McpTrace,
    projectName: string,
  ): Promise<Record<string, unknown>> {
    return this.artifacts.getChangeContext(projectName, trace.changeId);
  }

  getCanvas(trace: McpTrace, projectName: string): Promise<CanvasItem[]> {
    return projectMcpCanvas(this.artifacts, trace, projectName);
  }

  updateChangePhase(input: Parameters<PostgresArtifactRepository["updateChangePhase"]>[0]) {
    return this.artifacts.updateChangePhase(input);
  }

  synchronizeCompletedChange(
    trace: McpTrace,
    projectName: string,
    taskPlanMarkdown: string,
    verificationSummary: string,
    authors: Record<string, string>,
  ): Promise<McpTrace> {
    return synchronizeMcpCompletion(
      this.transport,
      this.artifacts,
      trace,
      projectName,
      taskPlanMarkdown,
      verificationSummary,
      authors,
    );
  }

  materializeTasks(
    trace: McpTrace,
    projectName: string,
    taskPlanMarkdown: string,
  ): Promise<ExecutionTask[]> {
    return materializeMcpTasks(this.artifacts, trace, projectName, taskPlanMarkdown);
  }

  acceptFinalValidation(trace: McpTrace, projectName: string): Promise<McpTrace> {
    return acceptMcpFinalValidation(this.transport, this.artifacts, trace, projectName);
  }

  close(): Promise<void> {
    return Promise.all([this.transport.close(), this.repositories?.projects.close(), this.repositories?.artifacts.close()]).then(() => undefined);
  }
}
