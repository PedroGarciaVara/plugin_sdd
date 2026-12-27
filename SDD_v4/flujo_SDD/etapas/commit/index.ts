import { audit, testAuthors, verificationSummary } from "../../application/workflow-policy.js";
import { commitWorktree, mergeApprovedWorktree, verifyCommitTree } from "../../adapters/git-adapter.js";
import { checkClosure } from "../verify/release-closure.js";
import { workflowNode, type WorkflowDependencies } from "../../grafo/workflow-node.js";

export const commitNode = ({ mcp, store }: WorkflowDependencies) => workflowNode(store, async (state) => {
  if (!state.worktreePath || !state.approved) throw new Error("La operación de commit requiere aprobación.");
  await checkClosure(state, mcp);
  const commit = await commitWorktree(state.worktreePath, state.requirementId);
  if (!state.branch) throw new Error("La operación de merge requiere una rama SDD.");
  await verifyCommitTree(state.worktreePath, commit, state.verifiedTree!);
  await mergeApprovedWorktree(state.projectRoot, commit);
  const mcpTrace = await mcp.synchronizeCompletedChange(
    { ...state.mcpTrace, gitCommit: commit }, state.projectName, state.taskPlanMarkdown,
    verificationSummary(state.checks, state.verificationOutput), testAuthors(store, state.requirementId),
  );
  return {
    stage: "terminal", terminalStatus: "completed", mcpTrace: { ...mcpTrace, gitCommit: commit },
    executionTasks: state.executionTasks.map(task => ({ ...task, status: "done" as const })),
    checks: [...state.checks, {
      node: "commit_and_finish", conclusion: "pass" as const, code: "COMMIT_PASS",
      summary: `Commit aprobado ${commit.slice(0, 12)}.`, at: new Date().toISOString(),
    }],
    events: audit(state, "commit", "Commit aprobado y fusionado en la rama principal por SDD v4."),
  };
});
