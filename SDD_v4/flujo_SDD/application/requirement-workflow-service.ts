import type { GraphState, Requirement } from "@sdd-v4/domain";
import { validateRequirementText } from "@sdd-v4/domain";
import { initialGraphState } from "./initial-state.js";
import {
  RefinementBlocked,
  RefinementPause,
  testAuthors,
  verificationSummary,
} from "./workflow-policy.js";
import { ensureMcpProject } from "./requirement-registration.js";
import type { McpTraceabilityPort } from "../ports/traceability.js";
import type { SddWorkflowGraphPort, WorkflowThreadConfig } from "../ports/workflow-graph.js";
import type { RequirementWorkflowStore } from "../ports/requirement-workflow-store.js";

export type WorkflowHttpResult = { statusCode: number; body: unknown };
export type ApprovalResult = WorkflowHttpResult & { background?: Promise<void> };

export class RequirementWorkflowService {
  private readonly approvalRuns = new Map<string, Promise<void>>();

  constructor(
    private readonly graph: SddWorkflowGraphPort,
    private readonly mcp: McpTraceabilityPort,
    private readonly store: RequirementWorkflowStore,
    private readonly refinementHostConfigured: boolean,
    private readonly checkClosure: (state: GraphState) => Promise<void>,
    private readonly prepareRepository: (root: string) => Promise<void>,
  ) {}

  isApprovalRunning(id: string): boolean {
    return this.approvalRuns.has(id);
  }

  async validate(id: string): Promise<WorkflowHttpResult> {
    const requirement = this.store.getRequirement(id);
    if (!requirement) return result(404, { error: "Requerimiento no encontrado." });
    if (!["draft", "blocked"].includes(requirement.status)) {
      return result(409, { error: "Este requisito ya se validó. Crea un incremento para cambiar su alcance." });
    }
    const validation = validateRequirementText(requirement.text);
    if (!validation.valid) return result(422, { validation });
    if (!requirement.mcpTrace) {
      const project = this.store.getProject(requirement.projectId);
      if (!project) return result(404, { error: "Proyecto no encontrado." });
      await this.prepareRepository(project.repoRoot);
      await ensureMcpProject(this.mcp, project);
      this.store.saveProject(project);
      requirement.mcpTrace = await this.mcp.registerRequirement(
        { name: project.name, workspaceRoot: project.workspaceRoot }, requirement,
      );
    }
    requirement.mcpTrace = await this.mcp.approveRequirements(
      requirement.mcpTrace,
      this.store.getProject(requirement.projectId)?.name ?? requirement.projectId,
    );
    requirement.status = "validated";
    requirement.validatedAt = new Date().toISOString();
    requirement.updatedAt = requirement.validatedAt;
    requirement.summary = "Requerimiento validado y listo para LangGraph.";
    this.store.saveRequirement(requirement);
    return result(200, { requirement, validation });
  }

  async start(id: string, experimental: unknown): Promise<WorkflowHttpResult> {
    const requirement = this.store.getRequirement(id);
    if (!requirement) return result(404, { error: "Requerimiento no encontrado." });
    if (experimental !== undefined && typeof experimental !== "boolean") {
      return result(400, { error: "INVALID_REFINEMENT_MODE" });
    }
    const preflightState = await this.graph.getState({ configurable: { thread_id: requirement.id } });
    const preflightValues = preflightState.values as Partial<GraphState>;
    if (experimental === true && (!this.mcp.hostApprovalReady || this.mcp.mode !== "mcp-sdd" || !this.refinementHostConfigured)) {
      return result(409, { error: "REFINEMENT_HOST_REQUIRED" });
    }
    if (experimental !== undefined && requirement.status === "running" && experimental !== Boolean(preflightValues.refinement)) {
      return result(409, { error: "REFINEMENT_MODE_LOCKED" });
    }
    const stale = Object.keys(preflightValues).length > 0 && (
      !preflightValues.projectId || (!preflightValues.worktreePath && preflightValues.stage !== "bootstrap")
    );
    const sessionsActive = this.store.listAgentSessions(requirement.id).some((session) =>
      ["preparing", "running", "verifying"].includes(session.status)
    );
    const resumable = requirement.status === "running" && preflightState.next.length > 0 && !sessionsActive;
    const exhausted = requirement.status === "validated" && preflightState.next.length === 0
      && preflightValues.terminalStatus === "blocked";
    if (requirement.status !== "validated" && !(requirement.status === "running" && (stale || resumable))) {
      return result(409, {
        error: "FLOW_NOT_VALIDATED",
        message: "Valida el requerimiento antes de iniciar el flujo.",
      });
    }
    const project = this.store.getProject(requirement.projectId);
    if (!project) return result(404, { error: "Proyecto no encontrado." });
    delete requirement.refinementPause;
    requirement.status = "running";
    this.store.saveRequirement(requirement);
    try {
      const config = runConfig(requirement.id);
      const existing = await this.graph.getState(config);
      const existingState = existing.values as Partial<GraphState>;
      const staleCheckpoint = Object.keys(existingState).length > 0 && (
        !existingState.projectId || (!existingState.worktreePath && existingState.stage !== "bootstrap")
      );
      if (staleCheckpoint || exhausted) this.store.resetLangGraphThread(requirement.id);
      const state = staleCheckpoint || exhausted || Object.keys(existingState).length === 0
        ? initialState(requirement, project)
        : null;
      if (state) state.refinement = experimental === true;
      if (state === null && existingState.terminalStatus === "running") this.sync(requirement, existingState as GraphState);
      const synced = await this.invoke(requirement, state);
      return result(200, { requirement: synced, events: this.store.events(id) });
    } catch (error) {
      if (error instanceof RefinementPause) {
        const current = this.store.getRequirement(id) ?? requirement;
        current.status = "running";
        current.refinementPause = error.details;
        current.summary = error.message;
        this.store.saveRequirement(current);
        return result(error.questionId ? 202 : 503, {
          requirement: current,
          refinement: error.details,
        });
      }
      const saved = this.store.loadCheckpoint(id);
      if (saved) this.sync(requirement, saved);
      requirement.status = "blocked";
      requirement.summary = error instanceof Error ? error.message : "Fallo no identificado.";
      requirement.updatedAt = new Date().toISOString();
      this.store.saveRequirement(requirement);
      this.store.addEvent({
        requirementId: id,
        stage: requirement.stage,
        kind: "check",
        at: requirement.updatedAt,
        message: `Ejecución bloqueada en ${requirement.stage}: ${requirement.summary}`,
      });
      return result(error instanceof RefinementBlocked ? 409 : 500, {
        error: error instanceof RefinementBlocked ? "REFINEMENT_BLOCKED" : "FLOW_FAILED",
        message: requirement.summary,
      });
    }
  }

  async approve(id: string): Promise<ApprovalResult> {
    const requirement = this.store.getRequirement(id);
    if (!requirement) return result(404, { error: "Run no encontrado." });
    const activeRun = this.approvalRuns.get(id);
    if (activeRun) return result(202, { requirement, processing: true });
    const config = runConfig(id);
    const snapshot = await this.graph.getState(config);
    const checkpoint = snapshot.values as GraphState;
    const artifactGate = snapshot.next.find((node) => node === "specification_approval" || node === "task_plan_approval");
    const finalGate = snapshot.next.includes("human_approval");
    if ((!artifactGate && !finalGate) || checkpoint.terminalStatus !== "awaiting_approval") {
      return result(409, { error: "No existe una aprobación independiente pendiente." });
    }
    if (finalGate) {
      try { await this.checkClosure(checkpoint); }
      catch (error) {
        return result(409, {
          error: "CLOSURE_NOT_VERIFIED",
          message: error instanceof Error ? error.message : "Evidencia insuficiente.",
        });
      }
    }
    delete requirement.refinementPause;
    requirement.status = "running";
    requirement.summary = "Aprobación registrada; el flujo continúa en segundo plano.";
    requirement.updatedAt = new Date().toISOString();
    this.store.saveRequirement(requirement);
    this.store.addEvent({
      requirementId: id, stage: requirement.stage, kind: "approval", at: requirement.updatedAt, message: requirement.summary,
    });
    const run = (async () => {
      try {
        await this.graph.resumeApproval(true, undefined, config);
        const resumed = await this.graph.getState(config);
        this.sync(this.store.getRequirement(id) ?? requirement, resumed.values as GraphState);
      } catch (error) {
        const current = this.store.getRequirement(id) ?? requirement;
        current.status = error instanceof RefinementPause ? "running" : "blocked";
        if (error instanceof RefinementPause) current.refinementPause = error.details;
        current.summary = error instanceof Error ? error.message : "Fallo al reanudar el flujo.";
        current.updatedAt = new Date().toISOString();
        this.store.saveRequirement(current);
        this.store.addEvent({
          requirementId: id, stage: current.stage, kind: "check", at: current.updatedAt, message: current.summary,
        });
      }
    })();
    this.approvalRuns.set(id, run);
    void run.finally(() => {
      if (this.approvalRuns.get(id) === run) this.approvalRuns.delete(id);
    });
    return { ...result(202, { requirement, processing: true }), background: run };
  }

  async reject(id: string, feedback: string): Promise<WorkflowHttpResult> {
    const requirement = this.store.getRequirement(id);
    if (!requirement) return result(404, { error: "Run no encontrado." });
    if (!feedback) return result(400, { error: "El feedback es obligatorio." });
    const config = runConfig(id);
    const snapshot = await this.graph.getState(config);
    const gate = snapshot.next.find((node) =>
      node === "specification_approval" || node === "task_plan_approval" || node === "human_approval"
    );
    if (!gate || (snapshot.values as GraphState).terminalStatus !== "awaiting_approval") {
      return result(409, { error: "No existe una revisión activa." });
    }
    await this.graph.resumeApproval(false, feedback, config);
    const resumed = await this.graph.getState(config);
    return result(200, { requirement: this.sync(requirement, resumed.values as GraphState) });
  }

  private async invoke(requirement: Requirement, state: GraphState | null): Promise<Requirement> {
    const config = runConfig(requirement.id);
    await this.graph.start(state, config);
    const snapshot = await this.graph.getState(config);
    return this.sync(requirement, snapshot.values as GraphState);
  }

  private sync(requirement: Requirement, state: GraphState): Requirement {
    this.store.saveCheckpoint(requirement.id, state);
    requirement.stage = state.stage;
    requirement.status = state.terminalStatus === "awaiting_approval" ? "awaiting_approval"
      : state.terminalStatus === "completed" ? "completed"
        : state.terminalStatus === "blocked" ? "blocked" : "running";
    requirement.worktreePath = state.worktreePath;
    requirement.branch = state.branch;
    requirement.attempt = state.attempt;
    requirement.checks = state.checks;
    requirement.specMarkdown = state.specMarkdown;
    requirement.taskPlanMarkdown = state.taskPlanMarkdown;
    requirement.diff = state.diff;
    requirement.mcpTrace = state.mcpTrace;
    requirement.summary = state.checks.at(-1)?.summary ?? "Flujo en ejecución.";
    requirement.updatedAt = new Date().toISOString();
    this.store.saveRequirement(requirement);
    return requirement;
  }
}

function result(statusCode: number, body: unknown): WorkflowHttpResult { return { statusCode, body }; }

function runConfig(id: string): WorkflowThreadConfig {
  return { recursionLimit: 60, configurable: { thread_id: id } };
}

function initialState(requirement: Requirement, project: NonNullable<ReturnType<RequirementWorkflowStore["getProject"]>>): GraphState {
  return initialGraphState(
    requirement.id,
    project.repoRoot,
    requirement.text,
    project.name,
    project.id,
    requirement.mcpTrace,
  );
}
