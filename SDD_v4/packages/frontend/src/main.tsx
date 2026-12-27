import { SystemCredentials } from "./SystemCredentials.js";
import { FlowView, type ProjectMode } from "./features/flow/FlowView.js";
import { RefinementPanel } from "./RefinementPanel.js";
import { CanvasView } from "./features/canvas/CanvasView.js";
import { SessionsView } from "./features/sessions/SessionsView.js";
import { AgentsView } from "./features/agents/AgentsView.js";
import { AuditView } from "./features/audit/AuditView.js";
import { LangGraphView } from "./features/graph/LangGraphView.js";
import { api, type ApiError } from "./features/api.js";
import { StrictMode, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Project, Requirement } from "@sdd-v4/domain";
import "./styles.css";


function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [requirements, setRequirements] = useState<Requirement[]>([]);
  const [selectedProject, setSelectedProject] = useState<string | null>(null);
  const [refinementId, setRefinementId] = useState<string | null>(null);
  const [selectedRequirement, setSelectedRequirement] = useState<string | null>(null);
  const [showProjectForm, setShowProjectForm] = useState(false);
  const [projectName, setProjectName] = useState("");
  const [projectPath, setProjectPath] = useState("");
  const [projectMode, setProjectMode] = useState<ProjectMode>("new");
  const [showArchiveConfirm, setShowArchiveConfirm] = useState(false);
  const [archiveConfirmName, setArchiveConfirmName] = useState("");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [message, setMessage] = useState("");
  const [sse, setSse] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [tab, setTab] = useState<"spec" | "plan" | "diff" | "logs">("spec");
  const [mcpHealth, setMcpHealth] = useState<{
    healthy: boolean;
    detail: string;
    hostApprovalReady?: boolean;
  } | null>(null);
  const [hostDatabaseUrl, setHostDatabaseUrl] = useState("");
  const [view, setView] = useState<"flow" | "canvas" | "graph" | "sessions" | "agents" | "audit" | "runtime">("flow");
  const selectedProjectRef = useRef<string | null>(null);
  const selectedRequirementRef = useRef<string | null>(null);

  const activeProject = projects.find((project) => project.id === selectedProject) ?? null;
  const projectRequirements = requirements.filter((requirement) => requirement.projectId === activeProject?.id);
  const activeRequirement = requirements.find(
    (requirement) => requirement.id === selectedRequirement && requirement.projectId === activeProject?.id,
  )
    ?? projectRequirements[0];
  const pause = activeRequirement?.refinementPause;
  const statusMessage = pause?.status === "waiting"
    ? "Ampliación pendiente de aprobación en MCP-SDD. Reanuda el flujo tras la decisión del host."
    : pause?.status === "retry"
      ? "Se conserva el avance del refinamiento. Pulsa Iniciar flujo SDD para reintentar."
      : message;
  const trimmedProjectName = projectName.trim();
  const trimmedProjectPath = projectPath.trim();
  const canCreateProject = trimmedProjectName.length > 0 && trimmedProjectPath.startsWith("/");

  useEffect(() => {
    selectedProjectRef.current = selectedProject;
  }, [selectedProject]);

  useEffect(() => {
    selectedRequirementRef.current = selectedRequirement;
  }, [selectedRequirement]);

  async function refresh() {
    const [projectResult, requirementResult] = await Promise.all([
      api<{ projects: Project[] }>("/api/projects"),
      api<{ requirements: Requirement[] }>("/api/requirements"),
    ]);
    const currentProjectId = selectedProjectRef.current;
    const currentRequirementId = selectedRequirementRef.current;
    const nextProjectId = currentProjectId && projectResult.projects.some((project) => project.id === currentProjectId)
      ? currentProjectId
      : projectResult.projects[0]?.id ?? null;
    const nextRequirements = requirementResult.requirements.filter(
      (requirement) => requirement.projectId === nextProjectId,
    );
    const nextRequirementId = currentRequirementId && nextRequirements.some(
      (requirement) => requirement.id === currentRequirementId,
    )
      ? currentRequirementId
      : nextRequirements[0]?.id ?? null;
    setProjects(projectResult.projects);
    setRequirements(requirementResult.requirements);
    setSelectedProject(nextProjectId);
    setSelectedRequirement(nextRequirementId);
    if (!nextProjectId) {
      setShowArchiveConfirm(false);
      setArchiveConfirmName("");
    }
  }

  useEffect(() => {
    void refresh();
    void api<{ healthy: boolean; detail: string; hostApprovalReady: boolean }>("/api/mcp/health")
      .then(setMcpHealth)
      .catch((error: unknown) => setMcpHealth({
        healthy: false,
        detail: error instanceof Error ? error.message : "MCP-SDD no disponible.",
      }));
    const stream = new EventSource("/api/events");
    stream.onopen = () => setSse(true);
    stream.addEventListener("ready", () => setSse(true));
    stream.addEventListener("sdd", () => void refresh());
    stream.onerror = () => setSse(false);
    return () => {
      stream.onopen = null;
      stream.onerror = null;
      stream.close();
    };
  }, []);

  const stages = [
    "bootstrap", "validate_runtime", "validate_host", "setup_worktree", "review_scope", "parse_spec",
    "validate_requirement", "specification_approval", "create_task_plan", "task_plan_approval",
    "prepare_validation_manifest", "implement",
    "capture_implementation", "testing", "capture_testing", "create_documentation", "verify", "validate_release_integrity", "human_approval", "commit", "terminal",
  ];
  const currentIndex = useMemo(
    () => Math.max(0, stages.indexOf(activeRequirement?.stage ?? "bootstrap")),
    [activeRequirement?.stage],
  );

  async function createProject() {
    if (!trimmedProjectName) {
      setMessage("El nombre del proyecto es obligatorio.");
      return;
    }
    if (!trimmedProjectPath) {
      setMessage("La ruta del proyecto es obligatoria.");
      return;
    }
    if (!trimmedProjectPath.startsWith("/")) {
      setMessage("La ruta del proyecto debe ser absoluta.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const workspaceRoot = projectMode === "new"
        ? `${trimmedProjectPath.replace(/\/+$/, "")}/${trimmedProjectName}`
        : trimmedProjectPath;
      const result = await api<{ project: Project }>("/api/projects", {
        method: "POST",
        body: JSON.stringify({ name: trimmedProjectName, workspaceRoot, mode: projectMode }),
      });
      selectedProjectRef.current = result.project.id;
      setSelectedProject(result.project.id);
      setSelectedRequirement(null);
      setShowProjectForm(false);
      setProjectName("");
      setProjectPath("");
      setProjectMode("new");
      setMessage(projectMode === "new"
        ? "Proyecto creado desde cero y persistido en SQLite."
        : "Proyecto existente registrado. Se conserva su historial Git.");
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "No se pudo crear el proyecto.");
    } finally {
      setBusy(false);
    }
  }

  async function archiveProject() {
    if (!activeProject) return;
    if (!archiveConfirmName.trim()) {
      setMessage("Debes confirmar el nombre exacto del proyecto.");
      return;
    }
    if (archiveConfirmName.trim() !== activeProject.name) {
      setMessage("El nombre de confirmación no coincide con el proyecto activo.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const result = await api<{ archived: boolean }>(`/api/projects/${encodeURIComponent(activeProject.id)}`, {
        method: "DELETE",
        body: JSON.stringify({ confirmName: archiveConfirmName.trim() }),
      });
      if (!result.archived) {
        throw new Error("No se pudo archivar el proyecto.");
      }
      setSelectedProject(null);
      setSelectedRequirement(null);
      setTitle("");
      setText("");
      setFeedback("");
      setTab("spec");
      setShowProjectForm(false);
      setShowArchiveConfirm(false);
      setArchiveConfirmName("");
      await refresh();
      setMessage("Proyecto archivado correctamente.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "No se pudo archivar el proyecto.");
    } finally {
      setBusy(false);
    }
  }

  async function addRequirement() {
    if (!activeProject) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await api<{ requirement: Requirement }>("/api/requirements", {
        method: "POST",
        body: JSON.stringify({ projectId: activeProject.id, title, text }),
      });
      setSelectedRequirement(result.requirement.id);
      setTab("spec");
      setTitle("");
      setText("");
      setMessage("Requerimiento añadido. Valídalo antes de iniciar LangGraph.");
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "No se pudo añadir el requerimiento.");
    } finally {
      setBusy(false);
    }
  }

  async function flowAction(action: "validate" | "start" | "approve") {
    if (!activeRequirement) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await api<{ requirement: Requirement; refinement?: {status:string;questionId?:string} }>(
        `/api/requirements/${activeRequirement.id}/${action}`,
        { method: "POST", body: JSON.stringify(action === "start" && activeRequirement.status === "validated" && refinementId === activeRequirement.id ? {refinement:true} : {}) },
      );
      setSelectedRequirement(result.requirement.id);
      if (action === "approve") setTab("spec");
      setMessage(result.refinement?.status === "waiting"
        ? "Ampliación pendiente de aprobación en MCP-SDD. Reanuda el flujo tras la decisión del host."
        : action === "validate"
        ? "Validación aprobada. Ya puedes arrancar el flujo SDD."
        : action === "start"
          ? "Flujo SDD iniciado con LangGraph; esperando aprobación humana."
          : "Aprobación registrada; el flujo continúa en segundo plano.");
      await refresh();
    } catch (error) {
      await refresh();
      setMessage(error instanceof Error ? error.message : "La operación no pudo completarse.");
    } finally {
      setBusy(false);
    }
  }

  async function rejectRun() {
    if (!activeRequirement) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await api<{ requirement: Requirement }>(
        `/api/requirements/${activeRequirement.id}/reject`,
        { method: "POST", body: JSON.stringify({ feedback }) },
      );
      setSelectedRequirement(result.requirement.id);
      setFeedback("");
      setMessage("Feedback aplicado. El agente ha repetido el ciclo y solicita una nueva revisión.");
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "No se pudo rechazar el run.");
    } finally {
      setBusy(false);
    }
  }

  async function acceptFinal() {
    if (!activeRequirement) return;
    setBusy(true);
    try {
      const result = await api<{ requirement: Requirement }>(
        `/api/requirements/${activeRequirement.id}/accept-final`,
        { method: "POST", body: "{}" },
      );
      setSelectedRequirement(result.requirement.id);
      setMessage("Cambio archivado en MCP-SDD.");
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "No se pudo archivar el cambio.");
    } finally {
      setBusy(false);
    }
  }

  async function configureHostRole() {
    setBusy(true);
    try {
      const response = await fetch("/api/mcp/configure-host", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ hostDatabaseUrl }),
      });
      if (!response.ok) {
        const error = await response.json() as ApiError;
        throw new Error(error.error ?? "No se pudo configurar el rol host.");
      }
      setHostDatabaseUrl("");
      setMcpHealth(await api("/api/mcp/health"));
      setMessage("Rol host MCP-SDD guardado con cifrado propio de SDD v4.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "No se pudo configurar el rol host.");
    } finally {
      setBusy(false);
    }
  }

  async function clearHostRole() {
    const response = await fetch("/api/mcp/configure-host", { method: "DELETE" });
    if (response.ok) {
      setMcpHealth(await api("/api/mcp/health"));
      setMessage("Credencial host de SDD v4 eliminada.");
    }
  }

  return (
    <main>
      <header>
        <div>
          <span className="eyebrow">LOCAL-ONLY · MONO-USUARIO</span>
          <h1>SDD Local <em>v4</em></h1>
        </div>
        <div className="runtime">
          <span className={sse ? "dot online" : "dot"} />
          <span>{sse ? "SSE conectado" : "SSE conectando"}</span>
          <span className="pill">SQLite local</span>
          <span className={`pill ${mcpHealth?.healthy && mcpHealth.hostApprovalReady ? "mcp-ok" : "mcp-blocked"}`}
            title={mcpHealth?.detail}>
            {mcpHealth?.healthy && mcpHealth.hostApprovalReady
              ? "Trazabilidad interna activa"
              : mcpHealth?.healthy
                ? "Trazabilidad · host pendiente"
                : "Trazabilidad bloqueada"}
          </span>
        </div>
      </header>

      <nav className="app-nav" aria-label="Menús SDD v4">
        <button className={view === "flow" ? "active" : ""} onClick={() => setView("flow")}>Flujo SDD</button>
        <button className={view === "canvas" ? "active" : ""} onClick={() => setView("canvas")}>Canvas Req → Test</button>
        <button className={view === "graph" ? "active" : ""} onClick={() => setView("graph")}>LangGraph Studio</button>
        <button className={view === "sessions" ? "active" : ""} onClick={() => setView("sessions")}>Sesiones</button>
        <button className={view === "agents" ? "active" : ""} onClick={() => setView("agents")}>Subagentes</button>
        <button className={view === "audit" ? "active" : ""} onClick={() => setView("audit")}>Registros</button>
        <button className={view === "runtime" ? "active" : ""} onClick={() => setView("runtime")}>Runtime / Credenciales</button>
      </nav>

      {view === "flow" && <FlowView
        activeProject={activeProject}
        activeRequirement={activeRequirement}
        projects={projects}
        projectRequirements={projectRequirements}
        busy={busy}
        showProjectForm={showProjectForm}
        projectMode={projectMode}
        projectName={projectName}
        projectPath={projectPath}
        canCreateProject={canCreateProject}
        showArchiveConfirm={showArchiveConfirm}
        archiveConfirmName={archiveConfirmName}
        hostDatabaseUrl={hostDatabaseUrl}
        mcpHealth={mcpHealth}
        title={title}
        text={text}
        refinementId={refinementId}
        feedback={feedback}
        tab={tab}
        stages={stages}
        currentIndex={currentIndex}
        setSelectedProject={setSelectedProject}
        setSelectedRequirement={setSelectedRequirement}
        setShowProjectForm={setShowProjectForm}
        setProjectMode={setProjectMode}
        setProjectName={setProjectName}
        setProjectPath={setProjectPath}
        setShowArchiveConfirm={setShowArchiveConfirm}
        setArchiveConfirmName={setArchiveConfirmName}
        setHostDatabaseUrl={setHostDatabaseUrl}
        setTitle={setTitle}
        setText={setText}
        setRefinementId={setRefinementId}
        setFeedback={setFeedback}
        setTab={setTab}
        setMessage={setMessage}
        createProject={createProject}
        archiveProject={archiveProject}
        configureHostRole={configureHostRole}
        addRequirement={addRequirement}
        flowAction={flowAction}
        rejectRun={rejectRun}
        acceptFinal={acceptFinal}
        refresh={refresh}
      />}

      {view === "canvas" && activeProject && <>
        <CanvasView projectId={activeProject.id} />
        {requirements.filter(r => r.projectId === activeProject.id).map(r =>
          <RefinementPanel key={r.id} requirement={r} />)}
      </>}
      {view === "canvas" && !activeProject && <section className="system-view"><p>Selecciona o crea un proyecto.</p></section>}
      {view === "graph" && (
        <LangGraphView projectId={activeProject?.id ?? null} requirements={requirements} />
      )}
      {view === "sessions" && <SessionsView />}
      {view === "agents" && <AgentsView />}
      {view === "audit" && <AuditView />}
      {view === "runtime" && (
        <section className="system-view runtime-view">
          <div><span className="label">Trazabilidad interna</span><h2>PostgreSQL y aprobaciones</h2></div>
          <SystemCredentials />
          <div className="runtime-metrics">
            <div><strong>{mcpHealth?.healthy ? "Sano" : "Bloqueado"}</strong><span>Catálogo/PostgreSQL</span></div>
            <div><strong>{mcpHealth?.hostApprovalReady ? "Listo" : "Pendiente"}</strong><span>Rol host humano</span></div>
            <div><strong>{projects.length}</strong><span>Proyectos locales</span></div>
            <div><strong>1</strong><span>SQLite local</span></div>
          </div>
          <pre>{mcpHealth?.detail ?? "Consultando MCP-SDD…"}</pre>
          <p className="notice">V4 usa un almacén cifrado propio. La URL host nunca se devuelve al navegador ni se guarda en SQLite.</p>
          {mcpHealth?.hostApprovalReady && (
            <button className="reject" onClick={() => void clearHostRole()}>Borrar credencial host de SDD v4</button>
          )}
        </section>
      )}

      {statusMessage && <div className="toast" role="status">{statusMessage}</div>}
    </main>
  );
}

const container = document.getElementById("root")!;
const state = globalThis as typeof globalThis & {
  __sddV4Root?: ReturnType<typeof createRoot>;
};
state.__sddV4Root ??= createRoot(container);
state.__sddV4Root.render(<StrictMode><App /></StrictMode>);
