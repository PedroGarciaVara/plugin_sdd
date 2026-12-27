import type { GraphState } from "@sdd-v4/domain";
import type { SddAgentRuntimePort } from "../ports/agents.js";
import type { McpTraceabilityPort } from "../ports/traceability.js";
import type { RefinementRuntimePort } from "../ports/refinement.js";
import type { SqliteStore } from "../../packages/backend/src/infrastructure/sqlite-store.js";

export type WorkflowPatch = Partial<GraphState>;
export type WorkflowNode = (state: GraphState) => Promise<WorkflowPatch>;
export type WorkflowDependencies = {
  agents: SddAgentRuntimePort;
  mcp: McpTraceabilityPort;
  refinement?: RefinementRuntimePort;
  store: SqliteStore;
};

export function workflowNode(
  store: SqliteStore,
  apply: (state: GraphState) => WorkflowPatch | Promise<WorkflowPatch>,
): WorkflowNode {
  return async (state: GraphState): Promise<WorkflowPatch> => {
    const patch = await apply(state);
    const next = { ...state, ...patch };
    store.saveCheckpoint(next.requirementId, next);
    const requirement = store.getRequirement(next.requirementId);
    if (requirement && next.terminalStatus === "running") {
      store.saveRequirement({
        ...requirement,
        status: "running",
        stage: next.stage,
        attempt: next.attempt,
        worktreePath: next.worktreePath,
        branch: next.branch,
        mcpTrace: next.mcpTrace,
        specMarkdown: next.specMarkdown,
        taskPlanMarkdown: next.taskPlanMarkdown,
        checks: next.checks,
        diff: next.diff,
        summary: next.events.at(-1)?.message ?? requirement.summary,
        updatedAt: new Date().toISOString(),
      });
    }
    for (const event of (next.events ?? []).slice(state.events.length)) {
      store.addEvent(event);
    }
    return patch;
  };
}
