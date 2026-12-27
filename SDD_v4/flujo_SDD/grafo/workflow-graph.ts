import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import type { GraphState } from "@sdd-v4/domain";
import type { SddAgentRuntimePort } from "../ports/agents.js";
import type { McpTraceabilityPort } from "../ports/traceability.js";
import type { RefinementRuntimePort } from "../ports/refinement.js";
import type { SqliteStore } from "../../packages/backend/src/infrastructure/sqlite-store.js";
import { SqliteSaver } from "./sqlite-checkpointer.js";
import {
  WORKFLOW_GRAPH_EDGES,
  WORKFLOW_GRAPH_ROUTES,
  workflowRouteKey,
  workflowRouteMap,
} from "./workflow-topology.js";
import { bootstrapNode } from "../etapas/bootstrap/index.js";
import { validateRuntimeNode } from "../etapas/validate_runtime/index.js";
import { validateHostNode } from "../etapas/validate_host/index.js";
import { setupWorktreeNode } from "../etapas/setup_worktree/index.js";
import { reviewScopeNode } from "../etapas/review_scope/index.js";
import { parseSpecNode } from "../etapas/parse_spec/index.js";
import { validateRequirementNode } from "../etapas/validate_requirement/index.js";
import { createTaskPlanNode } from "../etapas/create_task_plan/index.js";
import { prepareValidationManifestNode } from "../etapas/prepare_validation_manifest/index.js";
import { implementNode } from "../etapas/implement/index.js";
import { captureImplementationNode } from "../etapas/capture_implementation/index.js";
import { testingNode } from "../etapas/testing/index.js";
import { captureTestingNode } from "../etapas/capture_testing/index.js";
import { createDocumentationNode } from "../etapas/create_documentation/index.js";
import { verifyNode } from "../etapas/verify/index.js";
import { validateReleaseIntegrityNode } from "../etapas/validate_release_integrity/index.js";
import { specificationApprovalNode } from "../etapas/specification_approval/index.js";
import { taskPlanApprovalNode } from "../etapas/task_plan_approval/index.js";
import { humanApprovalNode } from "../etapas/human_approval/index.js";
import { commitNode } from "../etapas/commit/index.js";
import { terminalNode } from "../etapas/terminal/index.js";
import type { WorkflowDependencies, WorkflowNode } from "./workflow-node.js";

export {
  RefinementBlocked,
  RefinementPause,
  testAuthors,
  verificationSummary,
} from "../application/workflow-policy.js";
export { initialGraphState } from "../application/initial-state.js";
export { checkClosure } from "../etapas/verify/release-closure.js";

type GraphStateSchema = {
  [Key in keyof GraphState]-?: typeof Annotation<GraphState[Key]>;
};

const workflowStateSchema = {
  requirementId: Annotation<string>,
  refinement: Annotation<boolean>,
  executionTaskIndex: Annotation<number>,
  refinementIndex: Annotation<number>,
  verifiedTree: Annotation<string>,
  verificationAttempts: Annotation<NonNullable<GraphState["verificationAttempts"]>>,
  discoverySessions: Annotation<string[]>,
  scopeContext: Annotation<string>,
  projectRoot: Annotation<string>,
  projectId: Annotation<string>,
  requirementText: Annotation<string>,
  stage: Annotation<GraphState["stage"]>,
  attempt: Annotation<number>,
  maxRetries: Annotation<number>,
  validated: Annotation<boolean>,
  worktreePath: Annotation<string | null>,
  branch: Annotation<string | null>,
  checks: Annotation<GraphState["checks"]>,
  events: Annotation<GraphState["events"]>,
  approved: Annotation<boolean>,
  rejectionReason: Annotation<string | null>,
  specMarkdown: Annotation<string>,
  taskPlanMarkdown: Annotation<string>,
  diff: Annotation<string>,
  verificationOutput: Annotation<string>,
  projectName: Annotation<string>,
  mcpTrace: Annotation<GraphState["mcpTrace"]>,
  executionTasks: Annotation<GraphState["executionTasks"]>,
  terminalStatus: Annotation<GraphState["terminalStatus"]>,
} satisfies GraphStateSchema;

const State = Annotation.Root(workflowStateSchema);

export function buildWorkflowGraph(
  store: SqliteStore,
  mcp: McpTraceabilityPort,
  agents: SddAgentRuntimePort,
  refinement?: RefinementRuntimePort,
) {
  const dependencies: WorkflowDependencies = { agents, mcp, store, ...(refinement ? { refinement } : {}) };
  const graph = new StateGraph(State);
  const nodes: Record<string, WorkflowNode> = {
    bootstrap: bootstrapNode(dependencies),
    validate_runtime: validateRuntimeNode(dependencies),
    validate_host: validateHostNode(dependencies),
    setup_worktree: setupWorktreeNode(dependencies),
    review_scope: reviewScopeNode(dependencies),
    parse_spec: parseSpecNode(dependencies),
    validate_requirement: validateRequirementNode(dependencies),
    specification_approval: specificationApprovalNode(dependencies),
    create_task_plan: createTaskPlanNode(dependencies),
    task_plan_approval: taskPlanApprovalNode(dependencies),
    prepare_validation_manifest: prepareValidationManifestNode(dependencies),
    implement: implementNode(dependencies),
    capture_implementation: captureImplementationNode(dependencies),
    testing: testingNode(dependencies),
    capture_testing: captureTestingNode(dependencies),
    create_documentation: createDocumentationNode(dependencies),
    verify: verifyNode(dependencies),
    validate_release_integrity: validateReleaseIntegrityNode(dependencies),
    human_approval: humanApprovalNode(dependencies),
    commit: commitNode(dependencies),
    terminal: terminalNode(dependencies),
  };
  for (const [name, handler] of Object.entries(nodes)) graph.addNode(name, handler);
  for (const edge of WORKFLOW_GRAPH_EDGES) {
    graph.addEdge(
      (edge.source === "__start__" ? START : edge.source) as never,
      (edge.target === "__end__" ? END : edge.target) as never,
    );
  }
  for (const definition of WORKFLOW_GRAPH_ROUTES) {
    graph.addConditionalEdges(
      definition.source as never,
      (state) => workflowRouteKey(definition, state),
      workflowRouteMap(definition) as never,
    );
  }
  return graph.compile({ checkpointer: new SqliteSaver(store.database) });
}
