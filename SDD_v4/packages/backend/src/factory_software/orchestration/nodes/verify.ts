import type { GraphState } from "@sdd-v4/domain";
import { proposedTree, verifyWorktree } from "../../../git-adapter.js";
import { audit } from "../../../flow_sdd/application/workflow-policy.js";
import { verifyDeterministicNode } from "../../../validation-nodes.js";
import { workflowNode, type WorkflowDependencies } from "../workflow-node.js";
export { checkClosure } from "../release-closure.js";

export const verifyNode = ({ store }: WorkflowDependencies) => workflowNode(store, async (state: GraphState) => {
  if (!state.worktreePath) throw new Error("No hay worktree para verificar.");
  const before = await proposedTree(state.worktreePath);
  const browserPath = process.env.SDD_E2E_TEST_BROWSER_PATH;
  const result = await verifyWorktree(state.worktreePath, browserPath ? { browserPath } : {});
  const after = await proposedTree(state.worktreePath);
  if (result.passed && before !== after) throw new Error("Los archivos cambiaron durante las pruebas.");
  const patch = verifyDeterministicNode(state, result.passed, `${result.output}\n${result.diff}`.trim() || "Cambio verificado.");
  const previous = state.verificationAttempts ?? [];
  const noProgress = !result.passed && previous.at(-1)?.result === "FAIL" && previous.at(-1)?.tree === after;
  const disposition = result.passed ? "integrity_review" : noProgress ? "no_progress" : patch.terminalStatus === "blocked" ? "retry_limit" : "retry";
  return {
    ...patch,
    ...(noProgress ? { stage: "terminal" as const, terminalStatus: "blocked" as const } : {}),
    verificationAttempts: [...previous, {
      attempt: state.attempt, tree: after, rubric: "host-deterministic" as const,
      result: result.passed ? "PASS" as const : "FAIL" as const, disposition,
    }],
    verifiedTree: result.passed ? after : "",
    diff: result.diff,
    verificationOutput: result.output,
    events: audit(state, "verify", noProgress ? "La verificación volvió a fallar con el mismo árbol." : (patch.checks ?? state.checks).at(-1)?.summary ?? "Checks ejecutados."),
  };
});
