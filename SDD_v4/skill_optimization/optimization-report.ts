import { createHash, randomUUID } from "node:crypto";

/** Deliberately narrow input: callers cannot pass prompt text, logs, paths, or secrets. */
export type OptimizationOutcome = "PASS" | "FAIL" | "BLOCKED" | "NOT_RUN";
export type OptimizationEvent = {
  id: string;
  sessionId: string;
  projectId: string | null;
  changeId: string | null;
  role: "requirements" | "planning" | "execution" | "testing" | "documentation" | "unknown";
  phase: string;
  category: "error" | "correction" | "proposal" | "check";
  outcome: OptimizationOutcome;
  evidenceCount: number;
};
export type OptimizationReport = {
  id: string;
  schema: "skill.optimization.report.v1";
  generatedAt: string;
  from: string | null;
  to: string | null;
  coverage: "complete" | "partial" | "interrupted";
  cause: "none" | "collection_error" | "session_interrupted" | "unknown";
  omittedCount: number;
  eventCounts: Record<OptimizationEvent["category"], number>;
  outcomes: Record<OptimizationOutcome, number>;
  digest: string;
};

export type OptimizationConfig = { enabled: boolean; issue: "enabled" | "absent" | "invalid" };
export function optimizationConfig(value: unknown): OptimizationConfig {
  if (value === undefined || value === "") return { enabled: false, issue: "absent" };
  if (value === "1" || value === "true") return { enabled: true, issue: "enabled" };
  if (value === "0" || value === "false") return { enabled: false, issue: "enabled" };
  return { enabled: false, issue: "invalid" };
}

const id = (value: unknown): value is string => typeof value === "string" && /^[a-zA-Z0-9._:-]{1,128}$/.test(value);
const roles = new Set(["requirements", "planning", "execution", "testing", "documentation", "unknown"]);
const categories = new Set(["error", "correction", "proposal", "check"]);
const outcomes = new Set(["PASS", "FAIL", "BLOCKED", "NOT_RUN"]);

export function buildOptimizationReport(input: {
  enabled: boolean;
  events: readonly OptimizationEvent[];
  coverage: OptimizationReport["coverage"];
  cause: OptimizationReport["cause"];
  omittedCount?: number;
  generatedAt?: string;
  reportId?: string;
  from?: string;
  to?: string;
}): OptimizationReport | null {
  if (!input.enabled) return null;
  const valid = input.events.filter((e) => id(e.id) && id(e.sessionId) &&
    (e.projectId === null || id(e.projectId)) && (e.changeId === null || id(e.changeId)) &&
    roles.has(e.role) && id(e.phase) && categories.has(e.category) && outcomes.has(e.outcome) &&
    Number.isInteger(e.evidenceCount) && e.evidenceCount >= 0 && e.evidenceCount <= 10_000);
  const unique = [...new Map(valid.map((event) => [event.id, event])).values()];
  const count = <T extends string>(keys: readonly T[], key: (event: OptimizationEvent) => T) =>
    Object.fromEntries(keys.map((value) => [value, unique.filter((event) => key(event) === value).length])) as Record<T, number>;
  const body = {
    id: input.reportId ?? randomUUID(), schema: "skill.optimization.report.v1" as const,
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    from: input.from ?? null, to: input.to ?? null, coverage: input.coverage, cause: input.cause,
    omittedCount: Math.max(0, Math.trunc(input.omittedCount ?? (input.events.length - valid.length))),
    eventCounts: count(["error", "correction", "proposal", "check"] as const, e => e.category),
    outcomes: count(["PASS", "FAIL", "BLOCKED", "NOT_RUN"] as const, e => e.outcome),
  };
  const digest = createHash("sha256").update(JSON.stringify(body)).digest("hex");
  return { ...body, digest };
}
