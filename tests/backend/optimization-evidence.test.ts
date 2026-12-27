import assert from "node:assert/strict";
import test from "node:test";
import type { AgentSession, GraphState, RefinementHistory, Requirement } from "@sdd-v4/domain";
import {
  collectOptimizationEvidence,
  parseFailedTestCases,
  sanitizeOptimizationSummary,
} from "../../SDD_v4/skill_optimization/optimization-evidence.js";

const requirement = {
  id: "req-1", projectId: "project-1", title: "Example", text: "Private prompt context",
  status: "blocked", stage: "verify", validatedAt: null, createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z", worktreePath: null, branch: null, attempt: 2,
  summary: "", checks: [], specMarkdown: "", taskPlanMarkdown: "", diff: "",
  mcpTrace: { projectId: "project-1", changeId: "change-1", requirementId: "req-1",
    specificationId: null, taskPlanId: null, requirementStatus: "blocked",
    requirementApprovalEventId: null, specificationStatus: null, taskPlanStatus: null },
} as Requirement;

function session(overrides: Partial<AgentSession> = {}): AgentSession {
  return {
    id: "session-1", requirementId: requirement.id, projectId: requirement.projectId,
    agentId: "agent-1", agentName: "Implementer", phase: "execution", status: "completed",
    model: "model-x", workingDirectory: "/home/pedro/private", prompt: "sensitive prompt",
    output: "output with token=super-secret", startedAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:03Z", finishedAt: "2026-01-01T00:00:03Z",
    taskId: "task-1", taskKey: "task-key", taskTitle: "Implement",
    toolTrace: [{ id: "tool-1", name: "shell", result: "failed" }],
    skillDecision: { node: "implement", policy: "observe-v1", delivery: "confirmed", status: "selected",
      revision: 3, domains: ["backend"], candidatesConsidered: ["skill-a"], needs: ["implement"],
      versions: [{ id: "skill-a", digest: "abc" }] },
    ...overrides,
  };
}

function checkpoint(overrides: Partial<GraphState> = {}): GraphState {
  return {
    requirementId: requirement.id, projectRoot: "/tmp/project", projectId: requirement.projectId,
    requirementText: "Private requirement details", stage: "verify", attempt: 2, maxRetries: 3,
    validated: false, worktreePath: null, branch: null, checks: [], events: [], approved: false,
    rejectionReason: null, specMarkdown: "", taskPlanMarkdown: "", diff: "",
    verificationOutput: "not ok 1 - auth rejects invalid credentials\n# assertion body token=abc",
    projectName: "Example", mcpTrace: requirement.mcpTrace, executionTasks: [], terminalStatus: "blocked",
    verificationAttempts: [{ attempt: 2, tree: "tree-hash-input", rubric: "host-deterministic", result: "FAIL", disposition: "retry" }],
    ...overrides,
  };
}

test("collects session and latest failed test identifiers without prompts or output", () => {
  const result = collectOptimizationEvidence({ requirement, sessions: [session()], checkpoint: checkpoint() });
  const sessionEvent = result.evidence.find((item) => item.kind === "agent_session_evaluated");
  const testEvent = result.evidence.find((item) => item.kind === "test_run_failed");
  assert.equal(result.coverage, "complete");
  assert.equal(sessionEvent?.skillResolution?.status, "selected");
  assert.equal(sessionEvent?.skillResolution?.observedUse, "not_proven");
  assert.deepEqual((sessionEvent?.facts.toolTrace as { byName: Record<string, unknown> }).byName,
    { shell: { ok: 0, failed: 1, pending: 0 } });
  assert.deepEqual(testEvent?.facts.failedCases, ["auth rejects invalid credentials"]);
  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes("sensitive prompt"), false);
  assert.equal(serialized.includes("assertion body"), false);
  assert.equal(serialized.includes("super-secret"), false);
});

test("keeps prior failure details unavailable and marks missing session evidence partial", () => {
  const state = checkpoint({ verificationAttempts: [
    { attempt: 1, tree: "old", rubric: "host-deterministic", result: "FAIL", disposition: "retry" },
    { attempt: 2, tree: "new", rubric: "host-deterministic", result: "FAIL", disposition: "retry" },
  ] });
  const result = collectOptimizationEvidence({ requirement, sessions: [session({ skillDecision: undefined, toolTraceTruncated: true })], checkpoint: state });
  const failures = result.evidence.filter((item) => item.kind === "test_run_failed");
  assert.equal(failures[0]?.facts.failedCaseDetails, "unavailable");
  assert.equal(failures[1]?.facts.failedCaseDetails, "extracted");
  assert.equal(result.coverage, "partial");
  assert.ok(result.coverageReasons.includes("skill_resolution_not_recorded:session-1"));
  assert.ok(result.coverageReasons.includes("tool_trace_incomplete:session-1"));
});

test("records rejection and refinements with actor explicitly unverified", () => {
  const state = checkpoint({ verificationAttempts: [], verificationOutput: "", rejectionReason: "Authorization fails token=private-key", terminalStatus: "awaiting_approval" });
  const refinement: RefinementHistory = { taskKey: "task-key", taskTitle: "Update behavior", status: "waiting", reason: "", steps: [
    { session: "session-1", attempt: 2, iteration: 1, summary: "", version: 4, revision: 2,
      findings: ["Need explicit timeout"], decision: "reject", question: "q-7", addition: "Add timeout behavior", gate: false, parsed: true },
  ] };
  const result = collectOptimizationEvidence({ requirement, sessions: [session()], checkpoint: state, refinementHistory: [refinement] });
  const feedback = result.evidence.find((item) => item.kind === "user_feedback");
  const amendment = result.evidence.find((item) => item.kind === "requirement_amendment");
  assert.equal(feedback?.facts.actorStatus, "unverified");
  assert.equal((feedback?.facts.summary as string).includes("private-key"), false);
  assert.equal(amendment?.facts.actorStatus, "unverified");
  assert.equal(amendment?.facts.questionId, "q-7");
  assert.equal(amendment?.facts.specificationVersion, 4);
  assert.equal(collectOptimizationEvidence({ requirement, sessions: [session()], checkpoint: state, refinementHistory: [refinement] }).digest, result.digest);
});

test("extracts common test runner labels and sanitizes sensitive summaries", () => {
  assert.deepEqual(parseFailedTestCases("FAILED tests/test_api.py::test_auth - assertion body\nFAIL: test_login (suite.AuthTests)\n● UI › saves record"), [
    "tests/test_api.py::test_auth", "test_login (suite.AuthTests)", "UI › saves record",
  ]);
  assert.equal(sanitizeOptimizationSummary("Bearer abc token=secret postgres://user:pw@db/x /home/pedro/key"),
    "Bearer [redacted] token=[redacted] [redacted-url] [redacted-path]");
});
