import type { Project, Requirement } from "@sdd-v4/domain";
import { IncrementPanel } from "../../IncrementPanel.js";
import { RefinementPanel } from "../../RefinementPanel.js";

export type ProjectMode = "new" | "existing";

type FlowViewProps = {
  activeProject: Project | null;
  activeRequirement: Requirement | undefined;
  projects: Project[];
  projectRequirements: Requirement[];
  busy: boolean;
  showProjectForm: boolean;
  projectMode: ProjectMode;
  projectName: string;
  projectPath: string;
  canCreateProject: boolean;
  showArchiveConfirm: boolean;
  archiveConfirmName: string;
  hostDatabaseUrl: string;
  mcpHealth: { healthy: boolean; detail: string; hostApprovalReady?: boolean } | null;
  title: string;
  text: string;
  refinementId: string | null;
  feedback: string;
  tab: "spec" | "plan" | "diff" | "logs";
  stages: string[];
  currentIndex: number;
  setSelectedProject(value: string): void;
  setSelectedRequirement(value: string | null): void;
  setShowProjectForm(value: boolean): void;
  setProjectMode(value: ProjectMode): void;
  setProjectName(value: string): void;
  setProjectPath(value: string): void;
  setShowArchiveConfirm(value: boolean): void;
  setArchiveConfirmName(value: string): void;
  setHostDatabaseUrl(value: string): void;
  setTitle(value: string): void;
  setText(value: string): void;
  setRefinementId(value: string | null): void;
  setFeedback(value: string): void;
  setTab(value: "spec" | "plan" | "diff" | "logs"): void;
  setMessage(value: string): void;
  createProject(): Promise<void>;
  archiveProject(): Promise<void>;
  configureHostRole(): Promise<void>;
  addRequirement(): Promise<void>;
  flowAction(action: "validate" | "start" | "approve"): Promise<void>;
  rejectRun(): Promise<void>;
  acceptFinal(): Promise<void>;
  refresh(): Promise<void>;
};

export function FlowView(props: FlowViewProps) {
  const {
    activeProject, activeRequirement, projects, projectRequirements, busy, showProjectForm,
    projectMode, projectName, projectPath, canCreateProject, showArchiveConfirm, archiveConfirmName,
    hostDatabaseUrl, mcpHealth, title, text, refinementId, feedback, tab, stages, currentIndex,
    setSelectedProject, setSelectedRequirement, setShowProjectForm, setProjectMode, setProjectName,
    setProjectPath, setShowArchiveConfirm, setArchiveConfirmName, setHostDatabaseUrl, setTitle,
    setText, setRefinementId, setFeedback, setTab, setMessage, createProject, archiveProject,
    configureHostRole, addRequirement, flowAction, rejectRun, acceptFinal, refresh,
  } = props;
  return (
    <>
      {<section className="toolbar">
        <div>
          <span className="label">Proyecto activo</span>
          <select
            aria-label="Proyecto activo"
            value={activeProject?.id ?? ""}
            onChange={(event) => {
              setSelectedProject(event.target.value);
              setSelectedRequirement(null);
              setShowArchiveConfirm(false);
              setArchiveConfirmName("");
            }}
          >
            {projects.length === 0 && <option value="">Sin proyectos</option>}
            {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
          </select>
        </div>
        {activeProject && (
          <div className="archive-project">
            {!showArchiveConfirm ? (
              <button
                aria-label="Archivar proyecto"
                disabled={busy}
                onClick={() => {
                  setShowArchiveConfirm(true);
                  setArchiveConfirmName("");
                }}
              >
                Archivar proyecto
              </button>
            ) : (
              <div className="archive-confirmation">
                <p className="hint">
                  Escribe <strong>{activeProject.name}</strong> para archivar el proyecto.
                </p>
                <p className="hint">
                  Se archivará en MCP-SDD. Se conservan el código, el historial y los registros.
                </p>
                <input
                  aria-label="Confirmación del nombre"
                  value={archiveConfirmName}
                  onChange={(event) => setArchiveConfirmName(event.target.value)}
                  placeholder={activeProject.name}
                />
                <div className="actions">
                  <button
                    className="reject"
                    disabled={busy || archiveConfirmName.trim() !== activeProject.name}
                    onClick={() => void archiveProject()}
                  >
                    Confirmar archivo
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => {
                      setShowArchiveConfirm(false);
                      setArchiveConfirmName("");
                    }}
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        <button className="primary" onClick={() => setShowProjectForm(true)}>Crear proyecto</button>
      </section>}

      {mcpHealth?.healthy && mcpHealth.hostApprovalReady === false && (
        <section className="card host-role">
          <div>
            <strong>Rol host MCP-SDD requerido</strong>
            <p>La URL se cifra con almacenamiento propio de SDD v4 y solo se mantiene en memoria durante la ejecución.</p>
            <p className="hint">Ejemplo: postgresql+psycopg://mcp_sdd_host:MiClaveReal@127.0.0.1:5432/mcp_sdd. Sustituye MiClaveReal; no pegues los símbolos &lt; &gt;.</p>
          </div>
          <input
            type="password"
            aria-label="URL PostgreSQL del rol host MCP-SDD"
            value={hostDatabaseUrl}
            placeholder="postgresql+psycopg://usuario@host/base"
            onChange={(event) => setHostDatabaseUrl(event.target.value)}
          />
          <button className="primary" disabled={busy || !hostDatabaseUrl}
            onClick={() => void configureHostRole()}>Guardar y activar rol host</button>
        </section>
      )}

      {projects.length === 0 && !showProjectForm && (
        <section className="empty">
          <div className="orb">SDD</div>
          <h2>Sin proyectos</h2>
          <p>Crea o registra un proyecto para comenzar el flujo.</p>
          <button className="primary" onClick={() => setShowProjectForm(true)}>Crear proyecto</button>
        </section>
      )}

      {showProjectForm && (
        <section className="card create-project">
          <h2>{projectMode === "new" ? "Crear proyecto desde cero" : "Registrar proyecto existente"}</h2>
          <label>
            Nombre
            <input aria-label="Nombre del proyecto" value={projectName}
              onChange={(event) => setProjectName(event.target.value)} placeholder="Mi proyecto local" />
          </label>
          <label>
            {projectMode === "new" ? "Carpeta padre local absoluta" : "Ruta local absoluta del proyecto"}
            <input aria-label="Ruta del proyecto" value={projectPath}
              onChange={(event) => setProjectPath(event.target.value)} placeholder={projectMode === "new" ? "/home/usuario/proyectos" : "/home/usuario/mi-proyecto"} />
          </label>
          <label>
            Modo
            <select
              aria-label="Modo del proyecto"
              value={projectMode}
              onChange={(event) => setProjectMode(event.target.value as ProjectMode)}
            >
              <option value="new">Nuevo</option>
              <option value="existing">Existente (repo Git con commit)</option>
            </select>
          </label>
          {projectMode === "new" ? (
            <p className="hint">SDD creará <code>{projectPath.trim().replace(/\/+$/, "")}/{projectName.trim() || "nombre"}</code>, iniciará Git y creará el primer commit.</p>
          ) : (
            <p className="hint">
              Conserva historial y ficheros existentes. El repositorio debe ser Git y tener al menos un commit.

            </p>
          )}
          <div className="actions">
            <button disabled={busy || !canCreateProject} className="primary" onClick={() => void createProject()}>{projectMode === "new" ? "Crear y registrar" : "Registrar existente"}</button>
            <button onClick={() => setShowProjectForm(false)}>Cancelar</button>
          </div>
        </section>
      )}

      {activeProject && (
        <IncrementPanel key={activeProject.id} projectId={activeProject.id}
          parentId={activeRequirement?.id ?? null}
          refreshKey={`${activeRequirement?.id}-${activeRequirement?.updatedAt}-${busy}`}
          onPublished={id => {
            setSelectedRequirement(id);
            setMessage("Nuevo requisito registrado en MCP-SDD. Revisa y valida su alcance.");
            void refresh();
          }} />
      )}
      {activeProject && (
        <div className="workspace">
          <aside>
            <h2>Requerimientos</h2>
            <div className="requirement-list">
              {projectRequirements.length === 0 && <p className="muted">Sin requerimientos</p>}
              {projectRequirements.map((requirement) => (
                <button
                  key={requirement.id}
                  className={activeRequirement?.id === requirement.id ? "item active" : "item"}
                  onClick={() => setSelectedRequirement(requirement.id)}
                >
                  <strong>{requirement.title}</strong>
                  <span>{requirement.status}</span>
                </button>
              ))}
            </div>
            <div className="add-requirement">
              <h3>Añadir requerimiento</h3>
              <input aria-label="Título del requerimiento" value={title}
                onChange={(event) => setTitle(event.target.value)} placeholder="REQ: Título" />
              <textarea aria-label="Texto del requerimiento" value={text}
                onChange={(event) => setText(event.target.value)}
                placeholder="Como usuario, quiero ... CUANDO ..., EL SISTEMA DEBERÁ ..." />
              <button className="primary" disabled={busy || !title || !text}
                onClick={() => void addRequirement()}>Añadir requerimiento</button>
            </div>
          </aside>

          <section className="detail">
            <div className="section-heading">
              <div>
                <span className="label">LangGraph SDD</span>
                <h2>{activeRequirement?.title ?? "Selecciona o añade un requerimiento"}</h2>
              </div>
              {activeRequirement && <span className={`status ${activeRequirement.status}`}>{activeRequirement.status}</span>}
            </div>

            {activeRequirement ? (
              <>
                {activeRequirement.parentId && <button onClick={() => setSelectedRequirement(activeRequirement.parentId!)}>
                  Ver origen · {projectRequirements.find(r => r.id === activeRequirement.parentId)?.title}
                </button>}
                <div className="requirement-text">{activeRequirement.text}</div>
                {activeRequirement.mcpTrace && (
                  <div className="trace-ids">
                    <span>MCP change: {activeRequirement.mcpTrace.changeId}</span>
                    <span>Spec: {activeRequirement.mcpTrace.specificationStatus ?? "pending"}</span>
                    <span>Plan: {activeRequirement.mcpTrace.taskPlanStatus ?? "pending"}</span>
                  </div>
                )}
                <div className="graph" aria-label="Flujo LangGraph">
                  {stages.map((stage, index) => (
                    <div key={stage} className={`node ${index < currentIndex ? "done" : index === currentIndex ? "current" : ""}`}>
                      <span>{index + 1}</span>
                      <strong>{stage.replaceAll("_", " ")}</strong>
                    </div>
                  ))}
                </div>
                <div className="flow-actions">
                  <button disabled={busy || !["draft", "blocked"].includes(activeRequirement.status)}
                    onClick={() => void flowAction("validate")}>Validar requerimiento</button>
                  {activeRequirement.status === "validated" && (
                    <label>
                      <input type="checkbox" disabled={busy} checked={refinementId === activeRequirement.id}
                        onChange={event => setRefinementId(event.target.checked ? activeRequirement.id : null)} />
                      Refinamiento experimental por tarea
                    </label>
                  )}
                  <button className="primary" disabled={busy || !(
                    activeRequirement.status === "validated"
                    || (activeRequirement.status === "running"
                      && !activeRequirement.summary.includes("finalizado"))
                  )}
                    onClick={() => void flowAction("start")}>Iniciar flujo SDD</button>
                  {activeRequirement.status === "awaiting_approval" && (
                    <>
                      <button className="approve" disabled={busy}
                        onClick={() => void flowAction("approve")}>
                        {activeRequirement.stage === "specification_approval"
                          ? "Aprobar SPEC"
                          : activeRequirement.stage === "task_plan_approval"
                            ? "Aprobar plan"
                            : "Approve & Commit"}
                      </button>
                      <>
                        <textarea
                          className="feedback"
                          aria-label="Feedback de rechazo"
                          placeholder="Feedback obligatorio para reejecutar el agente"
                          value={feedback}
                          onChange={(event) => setFeedback(event.target.value)}
                        />
                        <button className="reject" disabled={busy || !feedback.trim()}
                          onClick={() => void rejectRun()}>Reject & Re-run Agent</button>
                      </>
                    </>
                  )}
                  {activeRequirement.mcpTrace?.archiveId && <strong>Archivado en MCP-SDD</strong>}
                  {activeRequirement.status === "completed" && !activeRequirement.mcpTrace?.archiveId && (
                    <button className="approve" disabled={busy}
                      onClick={() => void acceptFinal()}>Aceptar validación final & Archivar</button>
                  )}
                </div>
                <div className="tabs" role="tablist" aria-label="Artefactos de ejecución">
                  <button className={tab === "spec" ? "active" : ""} onClick={() => setTab("spec")}>spec.md</button>
                  <button className={tab === "plan" ? "active" : ""} onClick={() => setTab("plan")}>task_plan.md</button>
                  <button className={tab === "diff" ? "active" : ""} onClick={() => setTab("diff")}>Git Diff</button>
                  <button className={tab === "logs" ? "active" : ""} onClick={() => setTab("logs")}>Checks / Logs</button>
                </div>
                <pre className="artifact">
                  {tab === "spec"
                    ? activeRequirement.specMarkdown || "La especificación se genera al iniciar LangGraph."
                    : tab === "plan"
                      ? activeRequirement.taskPlanMarkdown || "El plan se genera desde la especificación."
                      : tab === "diff"
                        ? activeRequirement.diff || "Sin cambios verificados."
                        : activeRequirement.checks.map(
                          (check) => `[${check.conclusion.toUpperCase()}] ${check.node}: ${check.summary}`,
                        ).join("\n\n") || "Sin logs todavía."}
                </pre>
                <div className="checks">
                  <h3>Checks deterministas locales</h3>
                  {activeRequirement.checks.length === 0 && <p className="muted">Los nodos se ejecutarán al iniciar el flujo.</p>}
                  {activeRequirement.checks.map((check) => (
                    <div key={`${check.node}-${check.at}`} className="check">
                      <span className={`badge ${check.conclusion}`}>{check.conclusion}</span>
                      <div><strong>{check.node}</strong><p>{check.summary}</p></div>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="empty compact">
                <p>Añade el primer requerimiento para activar el grafo.</p>
              </div>
            )}
          </section>
        </div>
      )}

      {activeRequirement && <RefinementPanel requirement={activeRequirement} />}
    </>
  );
}
