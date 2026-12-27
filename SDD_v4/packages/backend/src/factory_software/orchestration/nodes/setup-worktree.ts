import { audit } from "../../../flow_sdd/application/workflow-policy.js";
import { setupWorktree } from "../../../git-adapter.js";
import { workflowNode, type WorkflowDependencies } from "../workflow-node.js";

export const setupWorktreeNode = ({ store }: WorkflowDependencies) => workflowNode(store, async (state) => {
  const worktree = await setupWorktree(state.projectRoot, state.requirementId);
  return {
    ...worktree,
    worktreePath: worktree.path,
    stage: "review_scope",
    events: audit(state, "setup_worktree", `Worktree aislado creado en ${worktree.branch}.`),
  };
});
