import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import type { GraphState } from "@sdd-v4/domain";
import type { SddAgentRuntimePort } from "../../flow_sdd/ports/agents.js";
import type { McpTraceabilityPort } from "../../flow_sdd/ports/traceability.js";
import type { RefinementRuntimePort } from "../../flow_sdd/ports/refinement.js";
import type { SqliteStore } from "../../sqlite-store.js";
import { SqliteSaver } from "../../sqlite-checkpointer.js";
import {
  WORKFLOW_GRAPH_EDGES,
  WORKFLOW_GRAPH_ROUTES,
  workflowRouteKey,
  workflowRouteMap,
} from "../../workflow-topology.js";
import { bootstrapNode } from "./nodes/bootstrap.js";
import { validateRuntimeNode } from "./nodes/validate-runtime.js";
import { validateHostNode } from "./nodes/validate-host.js";
import { setupWorktreeNode } from "./nodes/setup-worktree.js";
import { reviewScopeNode } from "./nodes/review-scope.js";
import { parseSpecNode } from "./nodes/parse-spec.js";
import { validateRequirementNode } from "./nodes/validate-requirement.js";
import { createTaskPlanNode } from "./nodes/create-task-plan.js";
import { prepareValidationManifestNode } from "./nodes/prepare-validation-manifest.js";
import { implementNode } from "./nodes/implement.js";
import { captureImplementationNode } from "./nodes/capture-implementation.js";
import { testingNode } from "./nodes/testing.js";
import { captureTestingNode } from "./nodes/capture-testing.js";
import { createDocumentationNode } from "./nodes/create-documentation.js";
import { verifyNode } from "./nodes/verify.js";
import { validateReleaseIntegrityNode } from "./nodes/validate-release-integrity.js";
import { specificationApprovalNode } from "./nodes/specification-approval.js";
import { taskPlanApprovalNode } from "./nodes/task-plan-approval.js";
import { humanApprovalNode } from "./nodes/human-approval.js";
import { commitNode } from "./nodes/commit.js";
import { terminalNode } from "./nodes/terminal.js";
import type { WorkflowDependencies, WorkflowNode } from "./workflow-node.js";

export {
  RefinementBlocked,
  RefinementPause,
  testAuthors,
  verificationSummary,
} from "../../flow_sdd/application/workflow-policy.js";
export { initialGraphState } from "../../flow_sdd/application/initial-state.js";
export { checkClosure } from "./release-closure.js";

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
