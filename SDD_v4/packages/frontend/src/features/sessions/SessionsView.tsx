import { useEffect, useState } from "react";
import type { AgentSessionView } from "@sdd-v4/domain";
import { api } from "../api.js";

export function SessionsView() {
  const [sessions, setSessions] = useState<AgentSessionView[]>([]);
  async function refresh() {
    const result = await api<{ sessions: AgentSessionView[] }>("/api/sessions");
    setSessions(result.sessions.slice().reverse());
  }
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 1_500);
    return () => window.clearInterval(timer);
  }, []);
  const active = sessions.filter((session) => ["preparing", "running", "verifying"].includes(session.status));
  return (
    <section className="system-view">
      <div className="section-heading">
        <div><span className="label">Copilot CLI · sesiones aisladas</span><h2>Sesiones de agentes SDD</h2></div>
        <span className="pill">{active.length} activas · {sessions.length} encargos</span>
      </div>
      <p className="muted">Cada tarea se ejecuta en una sesión propia. Solo se muestran mensajes, actividad y resultado legibles para una persona.</p>
      <div className="session-grid">
        {sessions.length === 0 && <p className="empty-message">Aún no hay sesiones. Valida e inicia un requisito desde Flujo SDD.</p>}
        {sessions.map((session) => (
          <article className={`session-card ${session.status}`} key={session.id}>
            <div className="session-title">
              <div><span className="label">{session.phase}</span><h3>{session.agentName}</h3></div>
              <span className={`badge ${session.status}`}>{session.status}</span>
            </div>
            {session.taskTitle && (
              <div className="session-task">
                <span>{session.taskKey ?? "Tarea"}</span>
                <strong>{session.taskTitle}</strong>
              </div>
            )}
            <div className="session-meta">
              <span>Origen <strong>{session.runtime === "fixture" ? "Simulación" : session.runtime === "copilot" ? "Copilot CLI" : "Sin registrar"}</strong></span>
              <span>Modelo <strong>{session.model}</strong></span>
              <span>Inicio <strong>{new Date(session.startedAt).toLocaleTimeString()}</strong></span>
              <span>Estado <strong>{session.status}</strong></span>
            </div>
            {session.skillDecision?.preparationGraph && (
              <details className="human-output">
                <summary>Preparación de contexto y skills · {session.skillDecision.preparationGraph.nodes.length} nodos</summary>
                <p className="muted">Run {session.skillDecision.preparationGraph.runId} enlazado a esta sesión.</p>
                <ol>
                  {session.skillDecision.preparationGraph.nodes.map((node) => (
                    <li key={`${session.id}-${node.id}`}>{node.id} · {node.status} · {node.elapsedMs} ms</li>
                  ))}
                </ol>
                {session.skillDecision.preparationFailureNode && (
                  <p className="muted">Fallo en {session.skillDecision.preparationFailureNode}.</p>
                )}
              </details>
            )}
            <div className="session-timeline" aria-label={`Actividad de ${session.agentName}`}>
              {session.timeline.length === 0 && <p className="muted">Esperando actividad del agente…</p>}
              {session.timeline.map((entry) => (
                <div className={`timeline-entry ${entry.kind}`} key={entry.id}>
                  <span className="timeline-icon" aria-hidden="true">
                    {entry.kind === "thinking" ? "◌"
                      : entry.kind === "reading" ? "◫"
                        : entry.kind === "editing" ? "✎"
                          : entry.kind === "running" ? "›_"
                            : entry.kind === "complete" ? "✓"
                              : entry.kind === "error" ? "!"
                                : "◇"}
                  </span>
                  <div><strong>{entry.label}</strong><p>{entry.detail}</p><small>{new Date(entry.timestamp).toLocaleTimeString()}</small></div>
                </div>
              ))}
            </div>
            {session.humanMessages.length > 0 && (
              <details className="human-output" open={session.status !== "running"}>
                <summary>Respuesta final legible</summary>
                {session.humanMessages.slice(-3).map((message, index) => <p key={`${session.id}-${index}`}>{message}</p>)}
              </details>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

