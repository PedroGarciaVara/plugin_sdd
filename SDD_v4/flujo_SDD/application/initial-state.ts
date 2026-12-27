import type { GraphState } from "@sdd-v4/domain";

export function initialGraphState(
  requirementId: string,
  projectRoot: string,
  requirementText: string,
  projectName: string,
  projectId: string,
  mcpTrace: GraphState["mcpTrace"],
): GraphState {
  return {
    requirementId,
    scopeContext: "",
    discoverySessions: [],
    projectRoot,
    projectId,
    requirementText,
    stage: "bootstrap",
    attempt: 0,
    maxRetries: 2,
    validated: false,
    worktreePath: null,
    branch: null,
    checks: [],
    events: [],
    approved: false,
    rejectionReason: null,
    specMarkdown: "",
    taskPlanMarkdown: "",
    diff: "",
    verificationOutput: "",
    projectName,
    mcpTrace,
    executionTasks: [],
    terminalStatus: "running",
    executionTaskIndex: 0,
  };
}
