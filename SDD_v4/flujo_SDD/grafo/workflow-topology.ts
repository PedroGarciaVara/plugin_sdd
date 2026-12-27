import type {
  GraphState,
  WorkflowGraphEdge,
  WorkflowGraphNode,
  WorkflowGraphNodeKind,
  WorkflowGraphTopology,
} from "@sdd-v4/domain";
import { buildSpecialistGraph, inspectSpecialistGraph } from "../../skill_registry/selection/specialist-graph.js";

export type WorkflowNodeId =
  | "__start__"
  | GraphState["stage"]
  | "__end__";

type NodeMetadata = {
  id: WorkflowNodeId;
  label: string;
  kind: WorkflowGraphNodeKind;
  description: string;
};

type RouteMetadata = {
  key: string;
  label: string;
  target: GraphState["stage"];
  matches: (state: GraphState) => boolean;
};

type RouteDefinition = {
  source: GraphState["stage"];
  routes: RouteMetadata[];
};

export const WORKFLOW_GRAPH_NODES: readonly NodeMetadata[] = [
  { id: "__start__", label: "Inicio", kind: "entry", description: "Entrada del flujo LangGraph." },
  { id: "bootstrap", label: "Bootstrap", kind: "system", description: "Inicializa el run y crea el checkpoint base." },
  { id: "validate_runtime", label: "Validar runtime", kind: "system", description: "Comprueba Node, Git y capacidades locales." },
  { id: "validate_host", label: "Validar host", kind: "system", description: "Comprueba las capacidades del entorno host." },
  { id: "setup_worktree", label: "Preparar worktree", kind: "system", description: "Aísla la implementación en una rama Git temporal." },
  { id: "review_scope", label: "Revisar alcance", kind: "system", description: "Recupera el requisito de origen y delimita el cambio y sus posibles regresiones." },
  { id: "parse_spec", label: "Generar especificación", kind: "agent", description: "Produce spec.md mediante el subagente de requisitos." },
  { id: "validate_requirement", label: "Validar requisito", kind: "system", description: "Evalúa integridad y criterios de la especificación." },
  { id: "specification_approval", label: "Aprobar SPEC", kind: "gate", description: "Interrumpe hasta una decisión explícita sobre la SPEC canónica." },
  { id: "create_task_plan", label: "Crear plan", kind: "agent", description: "Produce task_plan.md desde la especificación." },
  { id: "task_plan_approval", label: "Aprobar plan", kind: "gate", description: "Interrumpe hasta una decisión explícita sobre el task plan canónico." },
  { id: "prepare_validation_manifest", label: "Manifest de validación", kind: "system", description: "Compone las verificaciones requeridas para el cambio." },
  { id: "implement", label: "Implementar", kind: "agent", description: "Ejecuta el plan dentro del worktree aislado." },
  { id: "capture_implementation", label: "Hallazgos de desarrollo", kind: "system", description: "Convierte las propuestas de implementación en borradores vinculados." },
  { id: "testing", label: "Añadir tests", kind: "agent", description: "Crea y ejecuta pruebas asociadas al cambio." },
  { id: "capture_testing", label: "Hallazgos de pruebas", kind: "system", description: "Captura necesidades descubiertas durante las pruebas antes de verificar." },
  { id: "create_documentation", label: "Documentar", kind: "agent", description: "Actualiza la documentación del cambio mediante documentation-agent." },
  { id: "verify", label: "Verificar", kind: "system", description: "Ejecuta verificaciones deterministas y captura el diff." },
  { id: "validate_release_integrity", label: "Integridad del release", kind: "system", description: "Bloquea releases sin evidencias o artefactos suficientes." },
  { id: "human_approval", label: "Aprobación humana", kind: "gate", description: "Interrumpe el run hasta recibir una decisión humana." },
  { id: "commit", label: "Commit y merge", kind: "system", description: "Confirma y fusiona únicamente el worktree aprobado." },
  { id: "terminal", label: "Estado terminal", kind: "system", description: "Marca el run como completado o bloqueado." },
  { id: "__end__", label: "Fin", kind: "exit", description: "Salida final del grafo." },
] as const;

export const WORKFLOW_GRAPH_EDGES = [
  { source: "__start__", target: "bootstrap", label: null },
  { source: "bootstrap", target: "validate_runtime", label: null },
  { source: "setup_worktree", target: "review_scope", label: null },
  { source: "review_scope", target: "parse_spec", label: null },
  { source: "parse_spec", target: "validate_requirement", label: null },
  { source: "create_task_plan", target: "task_plan_approval", label: null },
  { source: "prepare_validation_manifest", target: "implement", label: null },
  { source: "capture_implementation", target: "testing", label: null },
  { source: "capture_testing", target: "create_documentation", label: null },
  { source: "create_documentation", target: "verify", label: null },
  { source: "commit", target: "terminal", label: null },
  { source: "terminal", target: "__end__", label: null },
] as const satisfies ReadonlyArray<{
  source: WorkflowNodeId;
  target: WorkflowNodeId;
  label: string | null;
}>;

export const WORKFLOW_GRAPH_ROUTES = [
  {
    source: "implement",
    routes: [
      { key: "next", label: "siguiente tarea", target: "implement", matches: state => state.executionTasks.length > 1 && (state.executionTaskIndex ?? state.refinementIndex ?? 0) < state.executionTasks.length },
      { key: "continue", label: "implementación completada", target: "capture_implementation", matches: state => state.executionTasks.length <= 1 || (state.executionTaskIndex ?? state.refinementIndex ?? 0) >= state.executionTasks.length },
    ],
  },
  {
    source: "testing",
    routes: [
      { key: "next", label: "siguiente tarea", target: "testing", matches: state => state.executionTasks.length > 1 && (state.executionTaskIndex ?? state.refinementIndex ?? 0) < state.executionTasks.length },
      { key: "continue", label: "pruebas completadas", target: "capture_testing", matches: state => state.executionTasks.length <= 1 || (state.executionTaskIndex ?? state.refinementIndex ?? 0) >= state.executionTasks.length },
    ],
  },
  {
    source: "validate_runtime",
    routes: [
      {
        key: "blocked",
        label: "runtime bloqueado",
        target: "terminal",
        matches: (state) => state.terminalStatus === "blocked",
      },
      {
        key: "continue",
        label: "runtime válido",
        target: "validate_host",
        matches: (state) => state.terminalStatus !== "blocked",
      },
    ],
  },
  {
    source: "validate_host",
    routes: [
      {
        key: "blocked",
        label: "host bloqueado",
        target: "terminal",
        matches: (state) => state.terminalStatus === "blocked",
      },
      {
        key: "continue",
        label: "host válido",
        target: "setup_worktree",
        matches: (state) => state.terminalStatus !== "blocked",
      },
    ],
  },
  {
    source: "validate_requirement",
    routes: [
      {
        key: "valid",
        label: "SPEC lista para aprobación",
        target: "specification_approval",
        matches: (state) => state.validated,
      },
      {
        key: "invalid",
        label: "requisito inválido",
        target: "terminal",
        matches: (state) => !state.validated,
      },
    ],
  },
  {
    source: "specification_approval",
    routes: [
      {
        key: "rejected",
        label: "SPEC rechazada con feedback",
        target: "parse_spec",
        matches: state => state.stage === "parse_spec",
      },
      {
        key: "approved",
        label: "SPEC aprobada",
        target: "create_task_plan",
        matches: state => state.stage !== "parse_spec",
      },
    ],
  },
  {
    source: "task_plan_approval",
    routes: [
      {
        key: "rejected",
        label: "plan rechazado con feedback",
        target: "create_task_plan",
        matches: state => state.stage === "create_task_plan",
      },
      {
        key: "approved",
        label: "plan aprobado",
        target: "prepare_validation_manifest",
        matches: state => state.stage !== "create_task_plan",
      },
    ],
  },
  {
    source: "verify",
    routes: [
      {
        key: "retry",
        label: "reintentar implementación",
        target: "implement",
        matches: (state) => state.stage === "implement",
      },
      {
        key: "blocked",
        label: "verificación bloqueada",
        target: "terminal",
        matches: (state) => state.stage === "terminal",
      },
      {
        key: "continue",
        label: "verificación superada",
        target: "validate_release_integrity",
        matches: (state) => state.stage !== "implement" && state.stage !== "terminal",
      },
    ],
  },
  {
    source: "validate_release_integrity",
    routes: [
      {
        key: "blocked",
        label: "integridad bloqueada",
        target: "terminal",
        matches: (state) => state.terminalStatus === "blocked",
      },
      {
        key: "continue",
        label: "listo para revisión",
        target: "human_approval",
        matches: (state) => state.terminalStatus !== "blocked",
      },
    ],
  },
  {
    source: "human_approval",
    routes: [
      {
        key: "approved",
        label: "aprobado",
        target: "commit",
        matches: (state) => state.stage === "commit",
      },
      {
        key: "rejected",
        label: "rechazado con feedback",
        target: "implement",
        matches: (state) => state.stage !== "commit",
      },
    ],
  },
] as const satisfies readonly RouteDefinition[];

export function workflowRouteKey(
  definition: RouteDefinition,
  state: GraphState,
): string {
  const route = definition.routes.find((candidate) => candidate.matches(state));
  if (!route) throw new Error(`No existe ruta válida desde ${definition.source}.`);
  return route.key;
}

export function workflowRouteMap(
  definition: RouteDefinition,
): Record<string, GraphState["stage"]> {
  return Object.fromEntries(definition.routes.map((route) => [route.key, route.target]));
}

type IntrospectableGraph = {
  getGraphAsync(): Promise<{
    nodes: Record<string, unknown>;
    edges: Array<{ source: string; target: string; conditional?: boolean }>;
    drawMermaid(): string;
  }>;
};

export async function inspectWorkflowGraph(
  graph: IntrospectableGraph,
): Promise<WorkflowGraphTopology> {
  const runtimeGraph = await graph.getGraphAsync();
  const knownNodes = new Set(Object.keys(runtimeGraph.nodes));
  const registeredIds = WORKFLOW_GRAPH_NODES.map(node => node.id);
  const duplicateIds = registeredIds.filter((id, index) => registeredIds.indexOf(id) !== index);
  if (duplicateIds.length) throw new Error(`Nodos duplicados en metadatos: ${[...new Set(duplicateIds)].join(", ")}.`);
  for (const node of WORKFLOW_GRAPH_NODES) if (!knownNodes.has(node.id)) {
    throw new Error(`El grafo compilado no contiene el nodo documentado ${node.id}.`);
  }
  for (const id of knownNodes) if (!registeredIds.includes(id as WorkflowNodeId)) {
    throw new Error(`El nodo compilado ${id} carece de metadatos de flujo.`);
  }
  const labels = new Map<string, string>();
  for (const definition of WORKFLOW_GRAPH_ROUTES) {
    for (const route of definition.routes) {
      labels.set(`${definition.source}:${route.target}:true`, route.label);
    }
  }
  const nodes: WorkflowGraphNode[] = registeredIds.map(id => ({
    ...WORKFLOW_GRAPH_NODES.find(node => node.id === id)!,
  }));
  const edges: WorkflowGraphEdge[] = runtimeGraph.edges.map(edge => {
    const key = `${edge.source}:${edge.target}:${edge.conditional === true}`;
    return {
      source: edge.source as WorkflowNodeId,
      target: edge.target as WorkflowNodeId,
      conditional: edge.conditional === true,
      label: labels.get(key) ?? null,
    };
  });

  const specialist = await inspectSpecialistGraph(buildSpecialistGraph({
    async candidates() {
      throw new Error("El subgrafo se inspecciona sin ejecutar la consulta al catálogo.");
    },
  }, undefined, undefined));
  const specialistLabels: Record<string, string> = {
    __start__: "Inicio de sesión agente",
    context_agent: "Agente de contexto",
    discover_skill_candidates: "Consultar Skill Registry",
    skill_agent: "Agente de selección de skills",
    __end__: "Contexto preparado",
  };
  const specialistKinds: Record<string, WorkflowGraphNodeKind> = {
    __start__: "entry",
    context_agent: "agent",
    discover_skill_candidates: "system",
    skill_agent: "agent",
    __end__: "exit",
  };
  const specialistSubgraph: WorkflowGraphTopology = {
    id: "agent_session_preparation",
    name: "Preparación de contexto y skills por sesión",
    description: "Grafo LangGraph independiente invocado por la preparación de una sesión agente. Su run se enlaza al AgentSession padre y guarda el resultado y la traza de sus nodos en skillDecision.",
    executionBoundary: "session-child",
    nodes: specialist.nodes.map((id) => ({
      id,
      label: specialistLabels[id] ?? id,
      kind: specialistKinds[id] ?? "system",
      description: id === "context_agent"
        ? "Recupera contexto y consulta codebase-memory-mcp mediante herramientas MCP de lectura."
        : id === "skill_agent"
          ? "Selecciona skills a partir del objetivo, el contexto y candidatos validados."
          : id === "discover_skill_candidates"
            ? "Consulta metadatos acotados del Skill Registry después de preparar el contexto."
            : "Límite del subgrafo de preparación por sesión.",
    })),
    edges: specialist.edges.map((edge) => ({
      ...edge,
      label: edge.source === "context_agent"
        ? "resumen del proyecto"
        : edge.source === "discover_skill_candidates"
          ? "candidatos"
          : null,
    })),
    mermaid: specialist.mermaid,
  };

  return {
    id: "sdd_v4",
    name: "Flujo SDD v4",
    description: "Topología real del grafo LangGraph.js que gobierna los runs de SDD v4.",
    nodes,
    edges,
    mermaid: runtimeGraph.drawMermaid(),
    subgraphs: [specialistSubgraph],
  };
}
