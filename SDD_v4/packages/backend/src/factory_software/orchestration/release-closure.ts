import type { GraphState } from "@sdd-v4/domain";
import { proposedTree } from "../../git-adapter.js";
import { verificationSummary } from "../../flow_sdd/application/workflow-policy.js";
import type { McpTraceabilityPort } from "../../flow_sdd/ports/traceability.js";

export async function checkClosure(state: GraphState, mcp: McpTraceabilityPort): Promise<void> {
  if (!state.worktreePath || !state.verifiedTree || await proposedTree(state.worktreePath) !== state.verifiedTree) {
    throw new Error("El contenido ha cambiado desde la verificación.");
  }
  verificationSummary(state.checks, state.verificationOutput);
  if (mcp.mode === "mcp-sdd" && !mcp.checkClosure) throw new Error("Falta el control de cierre del host.");
  await mcp.checkClosure?.(state);
}
