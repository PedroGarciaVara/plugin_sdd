import { audit } from "../../application/workflow-policy.js";
import { setupWorktree } from "../../adapters/git-adapter.js";
import { workflowNode, type WorkflowDependencies } from "../../grafo/workflow-node.js";

export const setupWorktreeNode = ({ store }: WorkflowDependencies) => workflowNode(store, async (state) => {
  const worktree = await setupWorktree(state.projectRoot, state.requirementId);
  return {
    ...worktree,
    worktreePath: worktree.path,
    stage: "review_scope",
    events: audit(state, "setup_worktree", `Worktree aislado creado en ${worktree.branch}.`),
  };
});
