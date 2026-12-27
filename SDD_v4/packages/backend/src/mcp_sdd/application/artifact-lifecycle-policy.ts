import type { McpTrace } from "../ports/traceability.js";

export function recordArtifactDecision(
  trace: McpTrace,
  artifact: "specification" | "task_plan",
  status: "approved" | "rejected",
  reason?: string,
): McpTrace {
  const version = artifact === "specification"
    ? trace.specificationRevision ?? trace.specificationVersion ?? 1
    : trace.taskPlanRevision ?? 1;
  return {
    ...trace,
    ...(artifact === "specification"
      ? { specificationStatus: status }
      : { taskPlanStatus: status }),
    artifactHistory: [...(trace.artifactHistory ?? []), {
      artifact,
      version,
      status,
      at: new Date().toISOString(),
      ...(reason ? { reason } : {}),
    }],
  };
}
