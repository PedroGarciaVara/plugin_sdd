import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { randomUUID } from "node:crypto";
import { selectSkills } from "@sdd-v4/domain/skill-selector";
import type {
  Candidate,
  Catalog,
  DiscoveryNeed,
  ProjectContextAgent,
  SkillSelectionAgent,
  SkillSelectionInput,
  SkillScope,
} from "../ports.js";
import type { Operation } from "@sdd-v4/domain";

export type SpecialistFlowInput = {
  scope: SkillScope;
  operation: Operation;
  needs: DiscoveryNeed[];
  skillNeeds: string[];
  tokenizer: string;
};

export type SpecialistFlowResult = {
  candidates: Candidate[];
  revision: number | null;
  contextSummary: string;
  contextSessionId: string;
  contextToolsUsed: string[];
  selectedIds: string[];
  skillSessionId: string;
  graphRunId: string;
  parentSessionId: string;
  nodeTrace: Array<{ id: string; status: "completed" | "failed"; elapsedMs: number }>;
};

export class SpecialistGraphExecutionError extends Error {
  constructor(
    readonly graphRunId: string,
    readonly parentSessionId: string,
    readonly nodeTrace: SpecialistFlowResult["nodeTrace"],
    readonly failedNode: string,
    options?: ErrorOptions,
  ) {
    super(`Falló el nodo de preparación ${failedNode}.`, options);
  }
}

const State = Annotation.Root({
  projectId: Annotation<string>,
  phase: Annotation<SkillScope["phase"]>,
  node: Annotation<Operation["node"]>,
  goal: Annotation<string>,
  projectContext: Annotation<string>,
  projectRoot: Annotation<string>,
  needs: Annotation<DiscoveryNeed[]>,
  skillNeeds: Annotation<string[]>,
  tokenizer: Annotation<string>,
  candidates: Annotation<Candidate[]>,
  revision: Annotation<number | null>,
  contextSummary: Annotation<string>,
  contextSessionId: Annotation<string>,
  contextToolsUsed: Annotation<string[]>,
  selectedIds: Annotation<string[]>,
  skillSessionId: Annotation<string>,
});

export function buildSpecialistGraph(
  catalog: Catalog,
  contextAgent: ProjectContextAgent | undefined,
  skillAgent: SkillSelectionAgent | undefined,
) {
  const graph = new StateGraph(State);
  graph.addNode("context_agent", async (state) => {
    if (!contextAgent) return { contextSummary: state.projectContext, contextSessionId: "", contextToolsUsed: [] };
    const result = await contextAgent.prepare({
      projectId: state.projectId,
      phase: state.phase,
      node: state.node,
      goal: state.goal,
      projectContext: state.projectContext,
      projectRoot: state.projectRoot,
    });
    return {
      contextSummary: result.contextSummary,
      contextSessionId: result.sessionId ?? "",
      contextToolsUsed: result.toolsUsed ?? [],
    };
  });
  graph.addNode("discover_skill_candidates", async (state) => {
    let timer: NodeJS.Timeout | undefined;
    try {
      const response = await Promise.race([
        catalog.candidates(
          { projectId: state.projectId, phase: state.phase },
          state.node,
          state.needs,
          state.tokenizer,
        ),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("timeout")), 1000);
        }),
      ]);
      return { candidates: response.items, revision: response.revision };
    } finally {
      clearTimeout(timer);
    }
  });
  graph.addNode("skill_agent", async (state) => {
    if (!skillAgent) {
      return {
        selectedIds: selectSkills({
          needs: state.skillNeeds,
          candidates: state.candidates,
          budget: 1500,
        }).ids,
        skillSessionId: "",
      };
    }
    const input: SkillSelectionInput = {
      projectId: state.projectId,
      phase: state.phase,
      node: state.node,
      goal: state.goal,
      projectContext: state.projectContext,
      contextSummary: state.contextSummary,
      candidates: state.candidates,
    };
    const result = await skillAgent.select(input);
    return { selectedIds: result.selectedIds, skillSessionId: result.sessionId ?? "" };
  });
  graph.addEdge(START, "context_agent" as never);
  graph.addEdge("context_agent" as never, "discover_skill_candidates" as never);
  graph.addEdge("discover_skill_candidates" as never, "skill_agent" as never);
  graph.addEdge("skill_agent" as never, END);
  return graph.compile();
}

export async function inspectSpecialistGraph(graph: {
  getGraphAsync(): Promise<{
    nodes: Record<string, unknown>;
    edges: Array<{ source: string; target: string; conditional?: boolean }>;
    drawMermaid(): string;
  }>;
}) {
  const actual = await graph.getGraphAsync();
  for (const [source, target] of [
    ["__start__", "context_agent"],
    ["context_agent", "discover_skill_candidates"],
    ["discover_skill_candidates", "skill_agent"],
    ["skill_agent", "__end__"],
  ]) {
    if (!actual.edges.some((edge) => edge.source === source && edge.target === target)) {
      throw new Error(`El subgrafo de especialistas no contiene ${source} → ${target}.`);
    }
  }
  return {
    nodes: Object.keys(actual.nodes),
    edges: actual.edges.map((edge) => ({
      source: edge.source,
      target: edge.target,
      conditional: edge.conditional === true,
    })),
    mermaid: actual.drawMermaid(),
  };
}

export async function runSpecialistGraph(
  graph: ReturnType<typeof buildSpecialistGraph>,
  input: SpecialistFlowInput,
): Promise<SpecialistFlowResult> {
  const graphRunId = `skill-preparation:${input.scope.parentSessionId ?? randomUUID()}`;
  const nodeTrace: SpecialistFlowResult["nodeTrace"] = [];
  let lastNodeAt = Date.now();
  const state: Record<string, unknown> = {
    projectId: input.scope.projectId,
    phase: input.scope.phase,
    node: input.operation.node,
    goal: input.operation.goal,
    projectContext: input.operation.projectContext ?? "",
    projectRoot: input.operation.projectRoot ?? "",
    needs: input.needs,
    skillNeeds: input.skillNeeds,
    tokenizer: input.tokenizer,
    candidates: [],
    revision: null,
    contextSummary: "",
    contextSessionId: "",
    contextToolsUsed: [],
    selectedIds: [],
    skillSessionId: "",
  };
  const expectedNodes = ["context_agent", "discover_skill_candidates", "skill_agent"];
  try {
    for await (const update of await graph.stream({
      ...state,
    }, { streamMode: "updates", configurable: { thread_id: graphRunId } })) {
      const now = Date.now();
      for (const [id, patch] of Object.entries(update)) {
        Object.assign(state, patch);
        nodeTrace.push({ id, status: "completed", elapsedMs: Math.max(0, now - lastNodeAt) });
        lastNodeAt = now;
      }
    }
  } catch (error) {
    const now = Date.now();
    const failedNode = expectedNodes[nodeTrace.length] ?? "unknown";
    nodeTrace.push({ id: failedNode, status: "failed", elapsedMs: Math.max(0, now - lastNodeAt) });
    throw new SpecialistGraphExecutionError(
      graphRunId,
      input.scope.parentSessionId ?? graphRunId,
      nodeTrace,
      failedNode,
      error instanceof Error ? { cause: error } : undefined,
    );
  }
  return {
    candidates: state.candidates as Candidate[],
    revision: state.revision as number | null,
    contextSummary: state.contextSummary as string,
    contextSessionId: state.contextSessionId as string,
    contextToolsUsed: state.contextToolsUsed as string[],
    selectedIds: state.selectedIds as string[],
    skillSessionId: state.skillSessionId as string,
    graphRunId,
    parentSessionId: input.scope.parentSessionId ?? graphRunId,
    nodeTrace,
  };
}
