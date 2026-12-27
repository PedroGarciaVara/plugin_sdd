import type { Requirement } from "@sdd-v4/domain";

const decisions = {approve:"Aprobada", reject:"Rechazada", pending:"Pendiente", "":""};
const outcomes = {passed:"Revisión superada", waiting:"Pendiente de decisión", blocked:"Escalado a revisión humana"};

export function RefinementPanel({requirement}: {requirement: Requirement | undefined}) {
  const traces = requirement?.refinementHistory;
  if (!requirement || !traces?.length) return null;
  return (
    <section className="refinement-history" aria-label={`Refinamiento de ${requirement.title}`}>
      <span className="label">Refinamiento por tarea · {requirement.title}</span>
      <h2>Turnos y decisiones</h2>
      {traces.map((trace, index) => (
        <article key={index}>
          <div className="refinement-line">
            <strong>{trace.taskKey} · {trace.taskTitle}</strong>
            <span className={`badge ${trace.status}`}>{outcomes[trace.status]}</span>
            {trace.status === "blocked" && <code>{trace.reason}</code>}
          </div>
          <ol>
            {trace.steps.map((step, i) => (
              <li key={i}>
                <div className="refinement-line">
                  <strong>Intento {step.attempt} · Iteración {step.iteration}</strong>
                  {step.version != null && <span>Versión {step.version} de la especificación</span>}
                  {step.revision != null && <span>Tarea v{step.revision}</span>}
                  <small>{step.duration} ms</small>
                </div>
                <div className="refinement-line">
                  {step.turns > 0 ? <span>Turno 1 · Ejecución</span> : <span>Sin ejecución completada</span>}
                  {step.turns > 1 && <span>Turno 2 · {step.parsed ? "Informe" : "Informe inválido"}</span>}
                  <strong className={step.gate ? "gate-ok" : "gate-alert"}>
                    {step.gate === null ? "Sin control" : step.gate ? "Control superado" : "Control fallido"}
                  </strong>
                </div>
                {step.summary && <p>{step.summary}</p>}
                <strong>Hallazgos ({step.findings.length})</strong>
                {step.findings.map((item, n) => <p key={n}>{item}</p>)}
                {step.decision && <div className="refinement-decision">
                  <strong>Ampliación · {decisions[step.decision]}</strong>
                  <p>{step.addition}</p>
                </div>}
                <small>Sesión {step.session || "sin identificar"}{step.question && " · Consulta MCP-SDD " + step.question}</small>
              </li>
            ))}
          </ol>
        </article>
      ))}
    </section>
  );
}
