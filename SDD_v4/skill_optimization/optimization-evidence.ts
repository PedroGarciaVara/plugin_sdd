import { createHash } from "node:crypto";
import type {
  AgentSession,
  GraphState,
  RefinementHistory,
  Requirement,
} from "@sdd-v4/domain";

export type OptimizationEvidenceKind =
  | "agent_session_evaluated"
  | "test_run_failed"
  | "test_run_passed"
  | "test_run_not_run"
  | "user_feedback"
  | "requirement_amendment";

export type OptimizationEvidence = {
  schema: "sdd.skill-optimization-evidence.v1";
  eventId: string;
  kind: OptimizationEvidenceKind;
  source: {
    system: "agent-session" | "langgraph-checkpoint" | "refinement-history";
    recordId: string;
    fieldPath: string;
    observedBy: "host";
    contentDigest: string;
  };
  correlation: {
    projectId: string;
    requirementId: string;
    changeId: string | null;
    runId: string | null;
    attempt: number | null;
    taskId: string | null;
    taskKey: string | null;
    sessionId: string | null;
    phase: string;
  };
  skillResolution?: {
    status: "none" | "selected" | "unresolved" | "unavailable" | "not_recorded";
    delivery: "simulated" | "confirmed" | "unavailable" | "not_recorded";
    revision: number | null;
    versions: Array<{ id: string; digest: string }>;
    candidatesConsidered: string[];
    observedUse: "not_proven";
  };
  facts: Record<string, unknown>;
  sensitivity: "sanitized-summary" | "restricted-reference";
};

export type OptimizationEvidenceCollection = {
  schema: "sdd.skill-optimization.collection.v1";
  requirementId: string;
  projectId: string;
  coverage: "complete" | "partial" | "interrupted";
  coverageReasons: string[];
  counts: {
    sessions: number;
    verificationAttempts: number;
    feedbackEvents: number;
    amendmentSteps: number;
    events: number;
  };
  evidence: OptimizationEvidence[];
  digest: string;
};

type CollectionInput = {
  requirement: Requirement;
  sessions: readonly AgentSession[];
  checkpoint?: GraphState | undefined;
  refinementHistory?: readonly RefinementHistory[];
  generatedAt?: string;
};

const MAX_SUMMARY = 1_200;
const MAX_FAILED_CASES = 50;

function digest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function eventId(sourceSystem: string, recordId: string, path: string, sourceDigest: string): string {
  return createHash("sha256")
    .update(`${sourceSystem}\0${recordId}\0${path}\0${sourceDigest}`)
    .digest("hex");
}

/** Redacts common credentials and host paths before any evidence leaves the collector. */
export function sanitizeOptimizationSummary(value: string, maxLength = MAX_SUMMARY): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [redacted]")
    .replace(/\b(password|passwd|secret|token|authorization|api[_-]?key|private[_-]?key)\b\s*[:=]\s*[^\s,;]+/gi, "$1=[redacted]")
    .replace(/\b(?:postgres(?:ql)?(?:\+\w+)?|https?):\/\/[^\s)]+/gi, "[redacted-url]")
    .replace(/(?:\/home\/|\/tmp\/)[^\s,;]+/g, "[redacted-path]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, Math.max(0, maxLength));
}

/** Extract only test identifiers from common host-runner formats, never assertion bodies. */
export function parseFailedTestCases(output: string, limit = MAX_FAILED_CASES): string[] {
  const found = new Set<string>();
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    const patterns = [
      /^not ok\s+\d+\s+-\s+(.+?)(?:\s+#.*)?$/i,
      /^FAILED\s+(.+?)(?:\s+-\s+.+)?$/i,
      /^(?:FAIL|ERROR):\s+(.+)$/i,
      /^●\s+(.+)$/,
    ];
    const match = patterns.map((pattern) => line.match(pattern)).find(Boolean);
    const label = match?.[1] ? sanitizeOptimizationSummary(match[1], 240) : "";
    if (label) found.add(label);
    if (found.size >= Math.max(0, limit)) break;
  }
  return [...found];
}

function sessionSkill(session: AgentSession): NonNullable<OptimizationEvidence["skillResolution"]> {
  const decision = session.skillDecision;
  if (!decision) {
    return {
      status: "not_recorded", delivery: "not_recorded", revision: null,
      versions: [], candidatesConsidered: [], observedUse: "not_proven",
    };
  }
  return {
    status: decision.status,
    delivery: decision.delivery,
    revision: decision.revision,
    versions: decision.versions.map(({ id, digest: versionDigest }) => ({ id, digest: versionDigest })),
    candidatesConsidered: (decision.candidatesConsidered ?? []).slice(0, 100),
    observedUse: "not_proven",
  };
}

function toolCounts(session: AgentSession) {
  const calls = session.toolTrace ?? [];
  const byName: Record<string, { ok: number; failed: number; pending: number }> = {};
  for (const call of calls) {
    const name = call.name || "other";
    const item = byName[name] ??= { ok: 0, failed: 0, pending: 0 };
    item[call.result]++;
  }
  return {
    capture: session.toolTrace === undefined ? "unavailable" : session.toolTraceTruncated ? "partial" : "recorded",
    truncated: session.toolTraceTruncated === true,
    total: calls.length,
    byName,
  };
}

export function collectOptimizationEvidence(input: CollectionInput): OptimizationEvidenceCollection {
  const { requirement } = input;
  const checkpoint = input.checkpoint;
  const sessions = input.sessions.filter((session) => session.requirementId === requirement.id);
  const evidence: OptimizationEvidence[] = [];
  const reasons = new Set<string>();
  const base = {
    projectId: requirement.projectId,
    requirementId: requirement.id,
    changeId: requirement.mcpTrace?.changeId ?? null,
  };

  if (!checkpoint) reasons.add("checkpoint_unavailable");
  if (sessions.length === 0) reasons.add("sessions_unavailable");

  for (const session of sessions) {
    const sourcePath = "AgentSession";
    const sourceDigest = digest({
      id: session.id, status: session.status, phase: session.phase, attempt: session.attempt,
      taskId: session.taskId, startedAt: session.startedAt, finishedAt: session.finishedAt,
      skillDecision: session.skillDecision ?? null, toolTrace: session.toolTrace ?? null,
      toolTraceTruncated: session.toolTraceTruncated ?? false,
    });
    evidence.push({
      schema: "sdd.skill-optimization-evidence.v1",
      eventId: eventId("agent-session", session.id, sourcePath, sourceDigest),
      kind: "agent_session_evaluated",
      source: { system: "agent-session", recordId: session.id, fieldPath: sourcePath, observedBy: "host", contentDigest: sourceDigest },
      correlation: {
        ...base,
        runId: requirement.mcpTrace?.executionRunId ?? null,
        attempt: session.attempt ?? null,
        taskId: session.taskId,
        taskKey: session.taskKey,
        sessionId: session.id,
        phase: session.phase,
      },
      skillResolution: sessionSkill(session),
      facts: {
        agentName: session.agentName,
        runtime: session.runtime ?? "unknown",
        status: session.status,
        model: sanitizeOptimizationSummary(session.model, 100),
        startedAt: session.startedAt,
        finishedAt: session.finishedAt,
        durationMs: session.finishedAt ? Math.max(0, Date.parse(session.finishedAt) - Date.parse(session.startedAt)) : null,
        toolTrace: toolCounts(session),
        usage: session.usage ? {
          source: session.usage.source,
          truncated: session.usage.truncated,
          models: session.usage.models.slice(0, 8),
          freshInputTokens: session.usage.freshInputTokens,
          cachedInputTokens: session.usage.cachedInputTokens,
          outputTokens: session.usage.outputTokens,
          costNanoAiu: session.usage.costNanoAiu,
        } : null,
      },
      sensitivity: "sanitized-summary",
    });
    if (session.status !== "completed") reasons.add(`session_${session.status}:${session.id}`);
    if (session.toolTrace === undefined || session.toolTraceTruncated) reasons.add(`tool_trace_incomplete:${session.id}`);
    if (!session.skillDecision) reasons.add(`skill_resolution_not_recorded:${session.id}`);
  }

  const verificationAttempts = checkpoint?.verificationAttempts ?? [];
  const verificationChecks = checkpoint?.checks.filter((check) => check.node === "verify_deterministic") ?? [];
  const lastVerificationIndex = verificationAttempts.length - 1;
  verificationAttempts.forEach((attempt, index) => {
    const isLatest = index === lastVerificationIndex;
    const failures = attempt.result === "FAIL" && isLatest
      ? parseFailedTestCases(checkpoint?.verificationOutput ?? "")
      : [];
    const detailAvailable = attempt.result !== "FAIL" || failures.length > 0;
    const sourcePath = `verificationAttempts[${index}]`;
    const check = verificationChecks[index];
    const outcome = attempt.result;
    const sourceDigest = digest({ attempt, check: check ?? null, outputDigest: isLatest ? digest(checkpoint?.verificationOutput ?? "") : null });
    evidence.push({
      schema: "sdd.skill-optimization-evidence.v1",
      eventId: eventId("langgraph-checkpoint", requirement.id, sourcePath, sourceDigest),
      kind: outcome === "PASS" ? "test_run_passed" : "test_run_failed",
      source: { system: "langgraph-checkpoint", recordId: requirement.id, fieldPath: sourcePath, observedBy: "host", contentDigest: sourceDigest },
      correlation: {
        ...base,
        runId: requirement.mcpTrace?.executionRunId ?? null,
        attempt: attempt.attempt,
        taskId: null,
        taskKey: null,
        sessionId: null,
        phase: "testing",
      },
      facts: {
        rubric: attempt.rubric,
        result: outcome,
        disposition: attempt.disposition,
        treeDigest: digest(attempt.tree),
        check: check ? { node: check.node, conclusion: check.conclusion, code: check.code, summary: sanitizeOptimizationSummary(check.summary), at: check.at } : null,
        failedCaseDetails: outcome === "FAIL" ? (detailAvailable ? "extracted" : "unavailable") : "not_applicable",
        failedCases: failures,
        verificationOutputDigest: isLatest ? digest(checkpoint?.verificationOutput ?? "") : null,
      },
      sensitivity: "sanitized-summary",
    });
    if (outcome === "FAIL" && !detailAvailable) reasons.add(`failed_test_details_unavailable:attempt-${attempt.attempt}`);
  });
  if (checkpoint && verificationAttempts.length === 0) {
    const notRun = checkpoint.checks.find((check) => check.node === "verify_deterministic" && check.conclusion !== "pass");
    if (notRun || checkpoint.stage === "verify" || checkpoint.terminalStatus === "blocked") {
      const sourcePath = "checks/verification-not-run";
      const sourceDigest = digest({ check: notRun ?? null, stage: checkpoint.stage, terminalStatus: checkpoint.terminalStatus });
      evidence.push({
        schema: "sdd.skill-optimization-evidence.v1",
        eventId: eventId("langgraph-checkpoint", requirement.id, sourcePath, sourceDigest),
        kind: "test_run_not_run",
        source: { system: "langgraph-checkpoint", recordId: requirement.id, fieldPath: sourcePath, observedBy: "host", contentDigest: sourceDigest },
        correlation: { ...base, runId: requirement.mcpTrace?.executionRunId ?? null, attempt: checkpoint.attempt, taskId: null, taskKey: null, sessionId: null, phase: "testing" },
        facts: { result: "NOT_RUN", stage: checkpoint.stage, terminalStatus: checkpoint.terminalStatus, check: notRun ? { code: notRun.code, summary: sanitizeOptimizationSummary(notRun.summary) } : null },
        sensitivity: "sanitized-summary",
      });
    }
  }

  if (checkpoint) {
    const feedbackEvents = checkpoint.events
      .map((event, index) => ({ event, index }))
      .filter(({ event }) => event.kind === "approval" && /reject|rechaz/i.test(event.message));
    const feedbackValues = feedbackEvents.length
      ? feedbackEvents.map(({ event, index }) => ({ path: `events[${index}]`, at: event.at, phase: event.stage, text: event.message }))
      : checkpoint.rejectionReason
        ? [{ path: "rejectionReason", at: null, phase: checkpoint.stage, text: checkpoint.rejectionReason }]
        : [];
    const seenFeedback = new Set<string>();
    for (const feedback of feedbackValues) {
      const summary = sanitizeOptimizationSummary(feedback.text);
      const sourceDigest = digest({ path: feedback.path, text: summary, at: feedback.at });
      if (seenFeedback.has(sourceDigest)) continue;
      seenFeedback.add(sourceDigest);
      evidence.push({
        schema: "sdd.skill-optimization-evidence.v1",
        eventId: eventId("langgraph-checkpoint", requirement.id, feedback.path, sourceDigest),
        kind: "user_feedback",
        source: { system: "langgraph-checkpoint", recordId: requirement.id, fieldPath: feedback.path, observedBy: "host", contentDigest: sourceDigest },
        correlation: { ...base, runId: requirement.mcpTrace?.executionRunId ?? null, attempt: checkpoint.attempt, taskId: null, taskKey: null, sessionId: null, phase: feedback.phase },
        facts: { actorStatus: "unverified", gate: feedback.phase, summary, occurredAt: feedback.at, originalTextRetainedAtSource: true },
        sensitivity: "sanitized-summary",
      });
    }
  }

  const refinements = input.refinementHistory ?? requirement.refinementHistory ?? [];
  let amendmentSteps = 0;
  for (const history of refinements) {
    history.steps.forEach((step, index) => {
      if (!step.addition && !step.question && !step.findings.length && !step.decision) return;
      amendmentSteps++;
      const sourcePath = `refinementHistory.${history.taskKey}.steps[${index}]`;
      const sourceDigest = digest({ taskKey: history.taskKey, taskTitle: history.taskTitle, step });
      evidence.push({
        schema: "sdd.skill-optimization-evidence.v1",
        eventId: eventId("refinement-history", requirement.id, sourcePath, sourceDigest),
        kind: "requirement_amendment",
        source: { system: "refinement-history", recordId: requirement.id, fieldPath: sourcePath, observedBy: "host", contentDigest: sourceDigest },
        correlation: {
          ...base, runId: requirement.mcpTrace?.executionRunId ?? null,
          attempt: step.attempt, taskId: null, taskKey: history.taskKey,
          sessionId: step.session || null, phase: "execution",
        },
        facts: {
          taskTitle: sanitizeOptimizationSummary(history.taskTitle, 240),
          questionId: step.question || null,
          decision: step.decision || "pending",
          actorStatus: "unverified",
          additionSummary: sanitizeOptimizationSummary(step.addition),
          findings: step.findings.slice(0, 20).map((finding) => sanitizeOptimizationSummary(finding, 240)),
          specificationVersion: step.version,
          taskRevision: step.revision,
          gatePassed: step.gate,
          parsed: step.parsed,
          historyStatus: history.status,
        },
        sensitivity: "sanitized-summary",
      });
    });
  }

  const expectedSessionIds = checkpoint?.discoverySessions ?? [];
  const recordedSessionIds = new Set(sessions.map((session) => session.id));
  const missingSessions = expectedSessionIds.filter((id) => !recordedSessionIds.has(id));
  if (missingSessions.length) reasons.add(`missing_sessions:${missingSessions.length}`);
  const unique = [...new Map(evidence.map((item) => [item.eventId, item])).values()]
    .sort((left, right) => left.eventId.localeCompare(right.eventId));
  const coverage: OptimizationEvidenceCollection["coverage"] = checkpoint?.terminalStatus === "blocked" && sessions.some((session) => session.status !== "completed")
    ? "interrupted"
    : reasons.size ? "partial" : "complete";
  const counts = {
    sessions: sessions.length,
    verificationAttempts: verificationAttempts.length,
    feedbackEvents: unique.filter((item) => item.kind === "user_feedback").length,
    amendmentSteps,
    events: unique.length,
  };
  const body = {
    schema: "sdd.skill-optimization.collection.v1" as const,
    requirementId: requirement.id,
    projectId: requirement.projectId,
    coverage,
    coverageReasons: [...reasons].sort(),
    counts,
    evidence: unique,
  };
  return { ...body, digest: digest(body) };
}
