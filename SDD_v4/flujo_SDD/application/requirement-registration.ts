import type { Project, Requirement } from "@sdd-v4/domain";
import type { McpTraceabilityPort } from "../ports/traceability.js";

export type RequirementRegistrationStore = { saveProject(project: Project): void };

export async function ensureMcpProject(
  mcp: McpTraceabilityPort,
  project: Project,
): Promise<Project> {
  if (project.mcpProjectId) return project;
  const identity = await mcp.registerProject(project.name, project.workspaceRoot);
  project.mcpProjectId = identity.projectId;
  project.mcpStatus = identity.status;
  project.mcpVersion = identity.version;
  return project;
}

export async function registerRequirement(
  store: RequirementRegistrationStore,
  mcp: McpTraceabilityPort,
  project: Project,
  title: string,
  text: string,
  localId: string,
): Promise<Requirement> {
  await ensureMcpProject(mcp, project);
  store.saveProject(project);
  const now = new Date().toISOString();
  const mcpTrace = await mcp.registerRequirement(
    { name: project.name, workspaceRoot: project.workspaceRoot },
    { id: localId, title, text },
  );
  return {
    id: localId,
    projectId: project.id,
    title,
    text,
    status: "draft",
    stage: "bootstrap",
    validatedAt: null,
    createdAt: now,
    updatedAt: now,
    worktreePath: null,
    branch: null,
    attempt: 0,
    summary: "Pendiente de validación.",
    checks: [],
    specMarkdown: "",
    taskPlanMarkdown: "",
    diff: "",
    mcpTrace,
  };
}
