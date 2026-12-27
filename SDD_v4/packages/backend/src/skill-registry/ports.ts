import type { Operation, SkillNode } from "@sdd-v4/domain";
export type { Operation, SkillNode } from "@sdd-v4/domain";

export type SkillPhase =
  | "requirements"
  | "planning"
  | "execution"
  | "testing"
  | "documentation";

export type SkillScope = {
  projectId: string;
  phase: SkillPhase;
  parentSessionId?: string;
};

export type SpecialistGraphTrace = {
  runId: string;
  parentSessionId: string;
  nodes: Array<{ id: string; status: "completed" | "failed"; elapsedMs: number }>;
};

export type Candidate = {
  id: string;
  covers: string[];
  tokens: number | null;
  requires?: string[];
  conflicts?: string[];
  score?: number;
  match?: "exact" | "text" | "dependency";
  digest: string;
  title?: string;
  description?: string;
  whenToUse?: string;
  whenToAvoid?: string;
  domains?: string[];
};

export type DiscoveryNeed = {
  domain: string;
  capability: string;
  terms?: readonly string[];
};

export type Catalog = {
  candidates(
    scope: SkillScope,
    node: SkillNode,
    needs: DiscoveryNeed[],
    tokenizer: string,
  ): Promise<{ revision: number | null; items: Candidate[] }>;
};

export type ContextSelectionInput = {
  projectId: string;
  phase: SkillPhase;
  node: SkillNode;
  goal: string;
  projectContext: string;
  candidates: Candidate[];
};

export type ProjectContextResult = {
  contextSummary: string;
  sessionId?: string;
  toolsUsed?: string[];
};

export type ProjectContextAgent = {
  prepare(input: Omit<ContextSelectionInput, "candidates"> & { projectRoot?: string }): Promise<ProjectContextResult>;
};

export type SkillSelectionInput = ContextSelectionInput & { contextSummary: string };

export type SkillSelectionResult = {
  selectedIds: string[];
  sessionId?: string;
};

export type SkillSelectionAgent = {
  select(input: SkillSelectionInput): Promise<SkillSelectionResult>;
};

export type SkillResolution = {
  inputFingerprint?: string;
  node: SkillNode;
  policy: "observe-v1";
  delivery: "simulated" | "confirmed" | "unavailable";
  status: "none" | "selected" | "unresolved" | "unavailable";
  revision: number | null;
  domains: string[];
  contextSummary?: string;
  contextAgentSessionId?: string;
  contextToolsUsed?: string[];
  skillAgentSessionId?: string;
  selector?: "skill-registry-agent" | "deterministic-test";
  candidatesConsidered?: string[];
  needs: string[];
  versions: Array<{ id: string; digest: string }>;
  preparationGraph?: SpecialistGraphTrace;
  preparationFailureNode?: string;
};

export type SkillResolver = {
  resolve(scope: SkillScope, operation: Operation): Promise<SkillResolution | undefined>;
};

export type SkillDocument = {
  id: string;
  digest: string;
  body: string;
};

export type SkillDocumentSelection = {
  revision: number;
  domains: readonly string[];
  versions: readonly { id: string; digest: string }[];
};

export type SkillDocumentDelivery = {
  mode?: "observe" | "active";
  read(decision: SkillResolution, scope: SkillScope): Promise<SkillDocument[]>;
};

export type SkillOutcomeRecord = {
  id: string;
  projectId: string;
  status: string;
  finishedAt: string | null;
  skillDecision?: SkillResolution;
};

export type OutcomeEvent = {
  eventId: string;
  sessionId?: string;
  decisionId?: string;
  status?: SkillResolution["status"] | "blocked";
  projectId: string;
  revision: number | null;
  result: "PASS" | "FAIL" | "BLOCKED" | "NOT_RUN";
  simulated: boolean;
  delivery: "skipped" | "simulated" | "confirmed" | "failed";
  used: boolean;
  versionIds: string[];
  evidenceRefs: string[];
  occurredAt: string;
};

export type EnqueueResult = {
  status: "queued" | "duplicate" | "conflict";
  eventId: string;
};

export type OutcomeSender = (event: OutcomeEvent) => Promise<void>;

export type SkillOutcomeRecorder = {
  record(input: SkillOutcomeRecord): void;
  close(): Promise<void>;
};

export type SkillRegistryBindings = {
  resolver: SkillResolver;
  delivery: SkillDocumentDelivery;
  close?: () => void | Promise<void>;
};
