import test from "node:test";
import assert from "node:assert/strict";
import { buildOptimizationReport, optimizationConfig } from "../../SDD_v4/skill_optimization/optimization-report.ts";

test("optimization reporting is off unless explicitly enabled and surfaces bad configuration", () => {
  assert.deepEqual(optimizationConfig(undefined), { enabled: false, issue: "absent" });
  assert.deepEqual(optimizationConfig("maybe"), { enabled: false, issue: "invalid" });
  assert.equal(buildOptimizationReport({ enabled: false, events: [], coverage: "complete", cause: "none" }), null);
});

test("freezes an allowlisted aggregate, deduplicates IDs, and preserves outcomes", () => {
  const clean = { id: "event-1", sessionId: "s-1", projectId: "p-1", changeId: null,
    role: "testing" as const, phase: "verify", category: "check" as const, outcome: "BLOCKED" as const, evidenceCount: 2 };
  const report = buildOptimizationReport({ enabled: true, events: [clean, clean], coverage: "partial", cause: "collection_error", generatedAt: "2026-01-01T00:00:00Z" });
  assert.ok(report);
  assert.equal(report.eventCounts.check, 1);
  assert.equal(report.outcomes.BLOCKED, 1);
  assert.equal(report.digest.length, 64);
  assert.equal(JSON.stringify(report).includes("prompt"), false);
  assert.equal(JSON.stringify(report).includes("secret"), false);
});

test("drops invalid values before report creation and counts omissions", () => {
  const report = buildOptimizationReport({ enabled: true, events: [{
    id: "bad id", sessionId: "s", projectId: null, changeId: null, role: "unknown", phase: "run",
    category: "error", outcome: "FAIL", evidenceCount: 0,
  } as never], coverage: "interrupted", cause: "session_interrupted" });
  assert.ok(report);
  assert.equal(report.omittedCount, 1);
  assert.equal(report.eventCounts.error, 0);
});
