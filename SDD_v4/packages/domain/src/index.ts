export type { Operation, SkillNode } from "./agent-operation.js";

export type Increment = {
  id: string;
  projectId: string;
  parentId: string | null;
  source: "manual" | "implementation" | "testing";
  title: string;
  text: string;
  criteria: string;
  revision: number;
  status: "draft" | "published" | "dismissed";
  requirementId: string | null;
  updatedAt: string;
};

export type Project = {
  id: string;
  name: string;
  workspaceRoot: string;
  repoRoot: string;
  createdAt: string;
  mcpProjectId: string;
  mcpStatus: string;
  mcpVersion: number;
};

export type RequirementStatus = "draft" | "validated" | "running" | "awaiting_approval" | "completed" | "blocked";
export type GraphStage =
  | "bootstrap"
  | "validate_runtime"
  | "validate_host"
  | "review_scope"
  | "parse_spec"
  | "validate_requirement"
  | "specification_approval"
  | "create_task_plan"
  | "task_plan_approval"
  | "prepare_validation_manifest"
  | "setup_worktree"
  | "implement"
  | "capture_implementation"
  | "testing"
  | "capture_testing"
  | "create_documentation"
  | "verify"
  | "validate_release_integrity"
  | "human_approval"
  | "commit"
  | "terminal";

export type RefinementStep = {
  attempt: number;
  iteration: number;
  session: string;
  turns: number;
  duration: number;
  parsed: boolean;
  gate: boolean | null;
  summary: string;
  version: number | null;
  revision: number | null;
  findings: string[];
  decision: "" | "approve" | "reject" | "pending";
  question: string;
  addition: string;
};

export type RefinementHistory = {
  taskKey: string;
  taskTitle: string;
  status: "passed" | "waiting" | "blocked";
  reason: string;
  steps: RefinementStep[];
};

export type Requirement = {
  refinementHistory?: RefinementHistory[];
  refinementPause?: { status: "waiting"; questionId: string } | { status: "retry" };
  parentId?: string | null;
  incrementId?: string;
  reviewThreadId?: string;
  id: string;
  projectId: string;
  title: string;
  text: string;
  status: RequirementStatus;
  stage: GraphStage;
  validatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  worktreePath: string | null;
  branch: string | null;
  attempt: number;
  summary: string;
  checks: CheckReceipt[];
  specMarkdown: string;
  taskPlanMarkdown: string;
  diff: string;
  mcpTrace: {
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
  };
};

export type CheckConclusion = "pass" | "fail" | "blocked";
export type CheckReceipt = {
  node: string;
  conclusion: CheckConclusion;
  code: string;
  summary: string;
  at: string;
};

export type EventRecord = {
  id: number;
  requirementId: string;
  kind: "node" | "check" | "approval" | "terminal";
  message: string;
  stage: GraphStage;
  at: string;
};

export type VerificationAttempt = {
  attempt: number;
  tree: string;
  rubric: "host-deterministic";
  result: "PASS" | "FAIL";
  disposition: "integrity_review" | "retry" | "retry_limit" | "no_progress";
};

export type GraphState = {
  verificationAttempts?: VerificationAttempt[];
  refinement?: boolean;
  executionTaskIndex?: number;
  /** @deprecated Legacy LangGraph checkpoint alias; use executionTaskIndex. */
  refinementIndex?: number;
  verifiedTree?: string;
  discoverySessions?: string[];
  scopeContext?: string;
  requirementId: string;
  projectRoot: string;
  projectId: string;
  requirementText: string;
  stage: GraphStage;
  attempt: number;
  maxRetries: number;
  validated: boolean;
  worktreePath: string | null;
  branch: string | null;
  checks: CheckReceipt[];
  events: Omit<EventRecord, "id">[];
  approved: boolean;
  rejectionReason: string | null;
  specMarkdown: string;
  taskPlanMarkdown: string;
  diff: string;
  verificationOutput: string;
  projectName: string;
  mcpTrace: Requirement["mcpTrace"];
  executionTasks: ExecutionTask[];
  terminalStatus: "running" | "awaiting_approval" | "completed" | "blocked";
};

export type AgentProfile = {
  id: string;
  name: string;
  phase: "requirements" | "planning" | "execution" | "testing" | "documentation";
  description: string;
  model: string;
  instructions: string;
  enabled: boolean;
  toolPolicy: AgentToolPolicy;
};

export type AgentToolPolicy = {
  /** Exact Copilot tool names exposed to this agent. Empty means no tools. */
  tools: string[];
  /** Permission patterns auto-approved for this session. */
  allow: string[];
  /** Permission patterns denied even when also present in allow. */
  deny: string[];
  /** IDs from the host-managed MCP catalog. */
  mcpServers: string[];
};

export type AgentUsage = {
  source: "stdout" | "retained-output";
  truncated: boolean;
  models: string[];
  promptSamples: number;
  meanPromptTokens: number | null;
  maxPromptTokens: number | null;
  freshInputTokens: number | null;
  cachedInputTokens: number | null;
  outputTokens: number | null;
  costNanoAiu: number | null;
};

export type SkillDecision = {
  inputFingerprint?: string;
  node: "enrichDraft" | "analyzeRequirementScope" | "parse_spec" | "create_task_plan" | "implement" | "testing" | "create_documentation";
  policy: "observe-v1";
  delivery: "simulated" | "confirmed" | "unavailable";
  status: "none" | "selected" | "unresolved" | "unavailable";
  revision: number | null;
  domains: string[];
  contextSummary?: string;
  contextAgentSessionId?: string;
  contextToolsUsed?: string[];
  skillAgentSessionId?: string;
  preparationFailureNode?: string;
  preparationGraph?: {
    runId: string;
    parentSessionId: string;
    nodes: Array<{ id: string; status: "completed" | "failed"; elapsedMs: number }>;
  };
  selector?: "skill-registry-agent" | "deterministic-test";
  candidatesConsidered?: string[];
  needs: string[];
  versions: { id: string; digest: string }[];
};

export type AgentToolTrace = { id: string; name: string; result: "pending" | "ok" | "failed" };

export type AgentSession = {
  attempt?: number;
  modelRouting?: { model: string; alternative: string; reason: "phase" | "complex" | "bounded" | "profile" };
  toolTrace?: AgentToolTrace[];
  toolTraceTruncated?: boolean;
  skillDecision?: SkillDecision;
  toolPolicy?: AgentToolPolicy;
  usage?: AgentUsage;
  runtime?: "fixture" | "copilot";
  id: string;
  requirementId: string;
  projectId: string;
  agentId: string;
  agentName: string;
  phase: AgentProfile["phase"];
  status: "preparing" | "running" | "verifying" | "completed" | "blocked" | "error";
  model: string;
  workingDirectory: string | null;
  prompt: string;
  output: string;
  startedAt: string;
  updatedAt: string;
  finishedAt: string | null;
  taskId: string | null;
  taskKey: string | null;
  taskTitle: string | null;
};

export type AgentTimelineItem = {
  id: string;
  timestamp: string;
  kind: "thinking" | "reading" | "editing" | "running" | "message" | "complete" | "error";
  label: string;
  detail: string;
};

export type AgentSessionView = AgentSession & {
  humanMessages: string[];
  timeline: AgentTimelineItem[];
};

export type ExecutionTask = {
  id: string;
  key: string;
  title: string;
  objective: string;
  acceptanceChecks: string[];
  status: "ready" | "in_progress" | "done";
};

export type CanvasItem = {
  description: string;
  id: string;
  key: string;
  title: string;
  status: string;
  type: "requirement" | "specification" | "task_plan" | "task" | "test";
  parentId: string | null;
  detail: string;
};

export type WorkflowGraphNodeKind = "entry" | "exit" | "system" | "agent" | "gate";

export type WorkflowGraphNode = {
  id: string;
  label: string;
  kind: WorkflowGraphNodeKind;
  description: string;
};

export type WorkflowGraphEdge = {
  source: string;
  target: string;
  conditional: boolean;
  label: string | null;
};

export type WorkflowGraphTopology = {
  id: string;
  name: string;
  description: string;
  nodes: WorkflowGraphNode[];
  edges: WorkflowGraphEdge[];
  mermaid: string;
  executionBoundary?: "nested" | "session-child";
  subgraphs?: WorkflowGraphTopology[];
};

export type WorkflowGraphRun = {
  requirement: Requirement;
  checkpoint: GraphState | null;
  pendingNodes: string[];
  checkpointStats: {
    checkpoints: number;
    writes: number;
    latestCheckpointId: string | null;
    latestParentCheckpointId: string | null;
  };
  sessions: AgentSession[];
  events: EventRecord[];
};

export function isSafeProjectName(value: unknown): value is string {
  return typeof value === "string" && /^[\p{L}\p{N}][\p{L}\p{N} _.-]{1,79}$/u.test(value.trim());
}

export function validateRequirementText(value: unknown): { valid: boolean; errors: string[]; warnings: string[] } {
  const text = typeof value === "string" ? value.trim() : "";
  const errors: string[] = [];
  const warnings: string[] = [];
  if (text.length < 10) errors.push("La descripción debe tener al menos 10 caracteres.");
  if (!/\bComo\b/i.test(text)) warnings.push("La fase spec_parser completará la historia de usuario.");
  if (!/\b(CUANDO|WHEN)\b/i.test(text)) warnings.push("La fase spec_parser formulará el criterio CUANDO/WHEN.");
  if (!/(SISTEMA\s+DEBER(?:Á|A)|SYSTEM\s+SHALL|DEBE)/i.test(text)) {
    warnings.push("La fase spec_parser derivará resultados verificables del objetivo.");
  }
  return { valid: errors.length === 0, errors, warnings };
}
