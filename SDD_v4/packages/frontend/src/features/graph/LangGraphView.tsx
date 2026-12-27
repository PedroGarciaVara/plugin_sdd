import { useEffect, useState } from "react";
import type { Requirement, WorkflowGraphRun, WorkflowGraphTopology } from "@sdd-v4/domain";
import { RefinementPanel } from "../../RefinementPanel.js";
import { api } from "../api.js";

export function LangGraphView({
  projectId,
  requirements,
}: {
  projectId: string | null;
  requirements: Requirement[];
}) {
  const projectRequirements = requirements.filter((item) => item.projectId === projectId);
  const [topology, setTopology] = useState<WorkflowGraphTopology | null>(null);
  const [studio, setStudio] = useState({
    command: "npm run studio",
    apiUrl: "http://127.0.0.1:2024",
    webUrl: "https://smith.langchain.com/studio/?baseUrl=http://127.0.0.1:2024",
  });
  const [studioHealth, setStudioHealth] = useState({ running: false, detail: "Comprobando…" });
  const [selectedRequirementId, setSelectedRequirementId] = useState<string>("");
  const [selectedNodeId, setSelectedNodeId] = useState<string>("__start__");
  const [run, setRun] = useState<WorkflowGraphRun | null>(null);

  useEffect(() => {
    void api<{
      graph: WorkflowGraphTopology;
      studio: { command: string; apiUrl: string; webUrl: string };
    }>("/api/langgraph/topology").then((result) => {
      setTopology(result.graph);
      setStudio(result.studio);
    });
  }, []);

  useEffect(() => {
    const selectedExists = projectRequirements.some((item) => item.id === selectedRequirementId);
    if (!selectedExists) setSelectedRequirementId(projectRequirements[0]?.id ?? "");
  }, [projectId, requirements, selectedRequirementId]);

  useEffect(() => {
    async function refresh() {
      const health = await api<{ running: boolean; detail: string }>("/api/langgraph/studio-health");
      setStudioHealth(health);
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), 3_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    async function refresh() {
      if (!selectedRequirementId) {
        setRun(null);
        return;
      }
      const result = await api<{ run: WorkflowGraphRun }>(
        `/api/langgraph/runs/${encodeURIComponent(selectedRequirementId)}`,
      );
      setRun(result.run);
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), 1_500);
    return () => window.clearInterval(timer);
  }, [selectedRequirementId]);

  const nodeWidth = 220;
  const nodeHeight = 76;
  const nodeGapX = 28;
  const nodeGapY = 58;
  const positions = new Map(
    (topology?.nodes ?? []).map((node, index) => [
      node.id,
      {
        x: 26 + (index % 3) * (nodeWidth + nodeGapX),
        y: 24 + Math.floor(index / 3) * (nodeHeight + nodeGapY),
      },
    ]),
  );
  const graphWidth = 3 * nodeWidth + 2 * nodeGapX + 52;
  const graphHeight = Math.max(
    180,
    Math.ceil((topology?.nodes.length ?? 0) / 3) * (nodeHeight + nodeGapY) + 24,
  );
  const selectedNode = topology?.nodes.find((node) => node.id === selectedNodeId)
    ?? topology?.nodes[0];
  const completedStages = new Set(run?.events.map((event) => event.stage) ?? []);
  const incomingEdges = topology?.edges.filter((edge) => edge.target === selectedNode?.id) ?? [];
  const outgoingEdges = topology?.edges.filter((edge) => edge.source === selectedNode?.id) ?? [];

  return (
    <section className="system-view graph-studio-view">
      <div className="graph-studio-heading">
        <div>
          <span className="label">LangGraph.js · topología en tiempo real</span>
          <h2>Inspector del flujo de agentes</h2>
          <p className="muted">Nodos, routing, checkpoints y sesiones derivados del grafo compilado de SDD v4.</p>
        </div>
        <div className="studio-actions">
          <span className={`studio-health ${studioHealth.running ? "running" : ""}`}>
            <span className="dot" /> {studioHealth.running ? "Studio API activa" : "Studio API detenida"}
          </span>
          <a
            className={`studio-link ${studioHealth.running ? "ready" : ""}`}
            href={studio.webUrl}
            target="_blank"
            rel="noreferrer"
          >
            Abrir LangSmith Studio
          </a>
        </div>
      </div>

      <div className="studio-command">
        <div>
          <strong>Servidor Studio a nivel de proyecto</strong>
          <p>Ejecuta este comando desde <code>SDD_v4</code>. No requiere instalación global ni Docker.</p>
        </div>
        <code>{studio.command}</code>
        <span title={studioHealth.detail}>API local: {studio.apiUrl}</span>
      </div>

      <div className="graph-controls">
        <label>
          Run del proyecto
          <select
            aria-label="Run LangGraph"
            value={selectedRequirementId}
            onChange={(event) => setSelectedRequirementId(event.target.value)}
          >
            {projectRequirements.length === 0 && <option value="">Sin runs disponibles</option>}
            {projectRequirements.map((requirement) => (
              <option key={requirement.id} value={requirement.id}>
                {requirement.title} · {requirement.status}
              </option>
            ))}
          </select>
        </label>
        {run && (
          <div className="run-metrics">
            <span className={`badge ${run.requirement.status}`}>{run.requirement.status}</span>
            <span><strong>{run.requirement.stage}</strong> stage</span>
            <span><strong>{run.requirement.attempt}</strong> intentos</span>
            <span><strong>{run.checkpointStats.checkpoints}</strong> checkpoints</span>
            <span><strong>{run.checkpointStats.writes}</strong> writes</span>
          </div>
        )}
      </div>

      <RefinementPanel requirement={projectRequirements.find(r => r.id === selectedRequirementId)} />
      <div className="graph-inspector-grid">
        <section className="graph-canvas" aria-label="Visualización del grafo LangGraph">
          {!topology && <p className="muted">Cargando topología compilada…</p>}
          {topology && (
            <svg
              className="workflow-svg"
              viewBox={`0 0 ${graphWidth} ${graphHeight}`}
              role="img"
              aria-label={`${topology.name}: ${topology.nodes.length} nodos y ${topology.edges.length} rutas`}
            >
              <defs>
                <marker id="graph-arrow" viewBox="0 0 10 10" refX="9" refY="5"
                  markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="#61708b" />
                </marker>
              </defs>
              {topology.edges.map((edge, index) => {
                const source = positions.get(edge.source);
                const target = positions.get(edge.target);
                if (!source || !target) return null;
                const goesBack = target.y < source.y || (target.y === source.y && target.x < source.x);
                const x1 = source.x + nodeWidth / 2;
                const y1 = source.y + (goesBack ? 0 : nodeHeight);
                const x2 = target.x + nodeWidth / 2;
                const y2 = target.y + (goesBack ? nodeHeight : 0);
                const bend = goesBack ? 90 + (index % 3) * 18 : Math.max(28, (y2 - y1) / 2);
                const d = `M ${x1} ${y1} C ${x1} ${y1 + bend}, ${x2} ${y2 - bend}, ${x2} ${y2}`;
                return (
                  <g key={`${edge.source}-${edge.target}-${index}`} className="graph-edge">
                    <path
                      d={d}
                      className={edge.conditional ? "conditional" : ""}
                      markerEnd="url(#graph-arrow)"
                    />
                    {edge.label && (
                      <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 5}>
                        {edge.label}
                      </text>
                    )}
                  </g>
                );
              })}
              {topology.nodes.map((node) => {
                const position = positions.get(node.id);
                if (!position) return null;
                const isCurrent = run?.requirement.stage === node.id;
                const isCompleted = completedStages.has(node.id as Requirement["stage"]);
                const isSelected = selectedNode?.id === node.id;
                return (
                  <g
                    className={`workflow-node ${node.kind} ${isCurrent ? "current" : ""} ${isCompleted ? "done" : ""} ${isSelected ? "selected" : ""}`}
                    key={node.id}
                    transform={`translate(${position.x} ${position.y})`}
                    role="button"
                    tabIndex={0}
                    aria-label={`${node.label}${isCurrent ? ", nodo actual" : ""}`}
                    onClick={() => setSelectedNodeId(node.id)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") setSelectedNodeId(node.id);
                    }}
                  >
                    <rect width={nodeWidth} height={nodeHeight} rx="12" />
                    <text className="node-kind" x="16" y="22">{node.kind}</text>
                    <text className="node-label" x="16" y="47">{node.label}</text>
                    {isCurrent && <circle cx={nodeWidth - 18} cy="20" r="6" />}
                  </g>
                );
              })}
            </svg>
          )}
          <div className="graph-legend">
            <span><i className="legend-node" /> Nodo</span>
            <span><i className="legend-agent" /> Agente</span>
            <span><i className="legend-gate" /> Gate humano</span>
            <span><i className="legend-route" /> Ruta condicional</span>
          </div>
        </section>

        <aside className="graph-detail">
          <span className="label">Nodo seleccionado</span>
          <h3>{selectedNode?.label ?? "Selecciona un nodo"}</h3>
          <p>{selectedNode?.description}</p>
          <div className="edge-list">
            <strong>Entradas</strong>
            {incomingEdges.map((edge, index) => (
              <span key={`incoming-${index}`}>{edge.source} · {edge.label ?? "directa"}</span>
            ))}
            {!incomingEdges.length && <span className="muted">Sin entradas</span>}
            <strong>Salidas</strong>
            {outgoingEdges.map((edge, index) => (
              <span key={`outgoing-${index}`}>{edge.target} · {edge.label ?? "directa"}</span>
            ))}
            {!outgoingEdges.length && <span className="muted">Sin salidas</span>}
          </div>
          {run && (
            <>
              <div className="checkpoint-detail">
                <span>Thread ID</span><code>{run.requirement.id}</code>
                <span>Último checkpoint</span><code>{run.checkpointStats.latestCheckpointId ?? "sin checkpoints"}</code>
                <span>Parent</span><code>{run.checkpointStats.latestParentCheckpointId ?? "—"}</code>
                <span>Pendientes</span><code>{run.pendingNodes.join(", ") || "ninguno"}</code>
              </div>
              <div className="run-timeline">
                <strong>Eventos recientes</strong>
                {run.events.slice(-7).reverse().map((event) => (
                  <div key={event.id}>
                    <span>{event.stage}</span>
                    <p>{event.message}</p>
                  </div>
                ))}
                {!run.events.length && <p className="muted">Este run no tiene eventos.</p>}
              </div>
            </>
          )}
        </aside>
      </div>

      <div className="graph-run-panels">
        <section>
          <span className="label">Sesiones de subagentes</span>
          {run?.sessions.length ? run.sessions.map((session) => (
            <div className="graph-session" key={session.id}>
              <span className={`badge ${session.status}`}>{session.status}</span>
              <div>
                <strong>{session.agentName}</strong>
                <small>{session.phase} · {session.model}</small>
              </div>
              <code>{session.id.slice(0, 12)}</code>
            </div>
          )) : <p className="muted">No hay sesiones para este run.</p>}
        </section>
        <section>
          <span className="label">Diagnóstico Studio</span>
          <ol>
            <li>Instalación local declarada en el <code>package.json</code> del proyecto.</li>
            <li>El Agent Server lee <code>langgraph.json</code> y expone el grafo <code>sdd_v4</code>.</li>
            <li>Studio se abre fuera de esta SPA porque es una aplicación web alojada por LangSmith.</li>
            <li>Para desarrollo local se desactiva el tracing remoto mediante configuración del proyecto.</li>
          </ol>
        </section>
      </div>

      <details className="mermaid-source">
        <summary>Fuente Mermaid generada por LangGraph</summary>
        <pre>{topology?.mermaid ?? "Cargando…"}</pre>
      </details>
      {topology?.subgraphs?.map((subgraph) => (
        <details className="mermaid-source" key={subgraph.id}>
          <summary>{subgraph.name} · {subgraph.executionBoundary === "session-child" ? "grafo independiente enlazado a la sesión" : "subgrafo LangGraph"}</summary>
          <p className="muted">{subgraph.description}</p>
          <pre>{subgraph.mermaid}</pre>
        </details>
      ))}
    </section>
  );
}

