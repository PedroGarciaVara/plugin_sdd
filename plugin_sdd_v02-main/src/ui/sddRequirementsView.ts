import * as vscode from 'vscode';
import { callHost, type RequirementsSnapshot } from './hostApprovals';
import { requirementsHtml } from './requirementsCanvas';
import {
  REQUIREMENT_COLUMNS,
  SPECIFICATION_COLUMNS,
  TASK_PLAN_COLUMNS,
  TASK_COLUMNS,
  type ProjectLocator,
  type RequirementsMcpClient,
  tableProjection,
} from '../mcp/requirementsMcpClient';
import { shouldApplyCascadeResponse } from './cascadeGeneration';
import { renderMarkdown } from './markdownRenderer';
import { logRequirementsEvent, type RequirementsLogSink } from './requirementsTelemetry';

export const REQUIREMENTS_COMMAND = 'sdd.requirements.open';
type RequirementArtifactType = 'requirement' | 'specification' | 'task_plan' | 'task';

export class SddRequirementsView {
  private panel: vscode.WebviewPanel | undefined;
  private selectedLocator: ProjectLocator | undefined;
  private readonly cascadeGeneration = { requirements: 0, specifications: 0, taskPlans: 0, tasks: 0 };
  private detailGeneration = 0;
  private activeCorrelationId: string | undefined;
  private panelReady = false;
  private setupMessage: string | undefined;

  public constructor(
    private readonly client: RequirementsMcpClient,
    private readonly output?: RequirementsLogSink,
  ) {}

  public register(context: vscode.ExtensionContext): void {
    context.subscriptions.push(vscode.commands.registerCommand(REQUIREMENTS_COMMAND,
      (locator?: ProjectLocator) => locator?.change_id
        ? this.open(locator)
        : vscode.commands.executeCommand('sdd.requirements.selectProject', locator)));
  }

  public open(locator: ProjectLocator, correlation_id?: string, setupMessage?: string): void {
    this.setupMessage = setupMessage;
    this.detailGeneration++;
    this.cascadeGeneration.requirements++;
    this.cascadeGeneration.specifications++;
    this.cascadeGeneration.taskPlans++;
    this.cascadeGeneration.tasks++;
    this.selectedLocator = locator;
    this.activeCorrelationId = correlation_id ?? this.client.createCorrelationId();
    if (this.panel) {
      this.panel.reveal(vscode.ViewColumn.One);
      if (this.panelReady) void this.refresh(this.activeCorrelationId);
      return;
    }
    this.panel = vscode.window.createWebviewPanel(
      'sddRequirements', 'Canvas SDD', vscode.ViewColumn.One,
      { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [], enableCommandUris: false },
    );
    const openedPanel = this.panel;
    this.panelReady = false;
    const messageSubscription = this.panel.webview.onDidReceiveMessage(
      (input: unknown) => {
        if (openedPanel !== this.panel || !input || typeof input !== 'object' || Array.isArray(input)) return;
        const message = input as Record<string, unknown>;
        if (typeof message.type !== 'string') return;
        if (message.type === 'ready') {
          if (!this.panelReady) { this.panelReady = true; void this.refresh(this.activeCorrelationId); }
          return;
        }
        if (!this.panelReady) return;
        if (message.type === 'open_sdd_chat') {
          void vscode.commands.executeCommand('workbench.action.chat.open');
          return;
        }
        if (this.setupMessage) {
          if (message.type === 'retry') void vscode.commands.executeCommand('sdd.requirements.selectProject', this.selectedLocator);
          return;
        }
        if (message.type === 'request_human_review' || message.type === 'request_revoke_validation') {
          void this.reviewRequirements(message.type === 'request_revoke_validation');
          return;
        }
        if (message.type === 'run_pending_tasks') {
          void this.runPendingTasks();
          return;
        }
        if (message.type === 'validate_specification' && boundedString(message.specification_id, 256)
          && Number.isSafeInteger(message.expected_version) && Number(message.expected_version) > 0) {
          void this.validateSpecification(message.specification_id, Number(message.expected_version));
          return;
        }
        if (message.type === 'reject_task' && boundedString(message.task_id, 256)
          && Number.isSafeInteger(message.expected_version) && Number(message.expected_version) > 0) {
          void this.rejectTask(message.task_id, Number(message.expected_version));
          return;
        }
        if (message.correlation_id !== undefined && !boundedString(message.correlation_id, 128)) return;
        if (message.type === 'retry') void this.refresh(this.client.createCorrelationId());
        if (message.type === 'selection_start' &&
            (message.artifact_type === 'requirement' || message.artifact_type === 'specification' || message.artifact_type === 'task_plan' || message.artifact_type === 'task') &&
            boundedString(message.correlation_id, 128)) {
          this.activeCorrelationId = message.correlation_id;
          logRequirementsEvent(this.output, 'selection.start', {
            correlation_id: message.correlation_id, operation: 'select_artifact',
            artifact_type: message.artifact_type,
          });
        }
        if (message.type === 'load_detail' &&
            (message.artifact_type === 'requirement' || message.artifact_type === 'specification' || message.artifact_type === 'task_plan' || message.artifact_type === 'task') &&
            boundedString(message.artifact_id, 256) && typeof message.request_id === 'number' && Number.isSafeInteger(message.request_id) && message.request_id > 0) {
          void this.loadDetail(
            message.artifact_type, message.artifact_id, message.request_id,
            boundedString(message.correlation_id, 128) ? message.correlation_id : this.activeCorrelationId,
          );
        }
        if (message.type === 'list_specifications' && boundedString(message.requirement_id, 256)) {
          void this.listSpecifications(
            message.requirement_id,
            boundedString(message.correlation_id, 128) ? message.correlation_id : this.activeCorrelationId,
          );
        }
        if (message.type === 'list_task_plans' && boundedString(message.specification_id, 256)) {
          void this.listTaskPlans(
            message.specification_id,
            boundedString(message.correlation_id, 128) ? message.correlation_id : this.activeCorrelationId,
          );
        }
        if (message.type === 'list_tasks' && boundedString(message.specification_id, 256)) {
          void this.listTasks(
            message.specification_id,
            boundedString(message.correlation_id, 128) ? message.correlation_id : this.activeCorrelationId,
          );
        }
      }, undefined, [],
    );
    this.panel.onDidDispose(() => {
      this.detailGeneration++;
      this.cascadeGeneration.requirements++;
      this.cascadeGeneration.specifications++;
      this.cascadeGeneration.taskPlans++;
      this.cascadeGeneration.tasks++;
      messageSubscription.dispose();
      if (this.panel === openedPanel) { this.panel = undefined; this.panelReady = false; }
    }, undefined, []);
    openedPanel.webview.html = requirementsHtml();
  }

  private reviewingRequirements = false;
  private runningPendingTasks = false;
  private async runPendingTasks(): Promise<void> {
    const locator = this.selectedLocator;
    if (this.runningPendingTasks || this.planningSpecification || this.reviewingRequirements || !locator?.project_name || !locator.change_id) return;
    this.runningPendingTasks = true;
    await this.panel?.webview.postMessage({ type: 'planning', active: true });
    let result: { status?: string; reason?: string } | undefined;
    try {
      result = await vscode.commands.executeCommand('sdd.execution.run', { project_name: locator.project_name, change_id: locator.change_id });
    } finally {
      this.runningPendingTasks = false;
      await this.panel?.webview.postMessage({ type: 'planning', active: false });
      if (locator === this.selectedLocator) {
        this.panel?.reveal(vscode.ViewColumn.One);
        await this.refresh();
        await this.panel?.webview.postMessage({ type: 'execution_result', status: result?.status ?? 'cancelled',
          message: result?.status === 'completed' ? 'Tareas validadas. Pendiente aceptación final del cambio.'
            : result?.reason ?? 'Ejecución cancelada antes de iniciar.' });
      }
    }
  }
  private rejectingTask = false;
  private async rejectTask(task_id: string, expected_version: number): Promise<void> {
    const locator = this.selectedLocator;
    if (this.rejectingTask || !locator?.project_name || !locator.change_id) return;
    this.rejectingTask = true;
    try {
      const task = await this.client.getTask(locator, task_id);
      if (task.current_version !== expected_version) throw new Error('La tarea cambió; actualiza el Canvas.');
      const reason = await vscode.window.showInputBox({ title: `Rechazar tarea: ${task.title}`,
        prompt: 'Explica por qué esta tarea ya no es necesaria. No se usa para fallos de tests.',
        validateInput: value => value.trim().length > 0 && value.length <= 2000 ? undefined : 'Introduce un motivo (1–2000 caracteres).' });
      if (!reason?.trim()) return;
      await callHost('reject_task', locator.project_name,
        { change_id: locator.change_id, task_id, expected_version, rejection_reason: reason.trim() });
    } catch (error) {
      vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
    } finally {
      this.rejectingTask = false;
      if (locator === this.selectedLocator) await this.refresh();
    }
  }
  private planningSpecification = false;
  private async validateSpecification(specification_id: string, expected_version: number): Promise<void> {
    const locator = this.selectedLocator;
    if (this.planningSpecification || !locator?.project_name || !locator.change_id) return;
    this.planningSpecification = true;
    await this.panel?.webview.postMessage({ type: 'planning', active: true });
    try {
      await vscode.commands.executeCommand('sdd.specifications.validate', {
        project_name: locator.project_name, change_id: locator.change_id, specification_id, expected_version,
      });
    } finally {
      this.planningSpecification = false;
      await this.panel?.webview.postMessage({ type: 'planning', active: false });
      if (locator === this.selectedLocator) await this.refresh();
    }
  }
  private async reviewRequirements(revoke = false): Promise<void> {
    const locator = this.selectedLocator;
    if (this.reviewingRequirements || !locator?.project_name || !locator.change_id) return;
    this.reviewingRequirements = true;
    try {
      await vscode.commands.executeCommand(revoke ? 'sdd.approvals.revokeRequirements' : 'sdd.approvals.approveRequirements', { project_name: locator.project_name, change_id: locator.change_id });
      if (locator === this.selectedLocator) {
        this.panel?.reveal(vscode.ViewColumn.One);
        await this.refresh();
      }
    } finally { this.reviewingRequirements = false; }
  }

  private async refresh(correlation_id = this.activeCorrelationId): Promise<void> {
    this.detailGeneration++;
    const generation = ++this.cascadeGeneration.requirements;
    this.cascadeGeneration.specifications++;
    this.cascadeGeneration.taskPlans++;
    this.cascadeGeneration.tasks++;
    const panel = this.panel;
    const locator = this.selectedLocator;
    if (!panel || !locator) return;
    const flowId = correlation_id ?? this.client.createCorrelationId();
    const startedAt = Date.now();
    logRequirementsEvent(this.output, 'requirements_load.start', {
      correlation_id: flowId, operation: 'list_requirements',
    });
    await panel.webview.postMessage({ type: 'loading', context: { project: locator.project_name, change_id: locator.change_id }, scope: JSON.stringify(locator) });
    if (this.setupMessage) {
      await panel.webview.postMessage({ type: 'setup_required', message: this.setupMessage,
        project_name: locator.project_name });
      return;
    }
    const result = await this.client.listRequirements(locator, flowId);
    if (!shouldApplyCascadeResponse(generation, this.cascadeGeneration.requirements) || panel !== this.panel) {
      logRequirementsEvent(this.output, 'requirements_load.end', {
        correlation_id: flowId, operation: 'list_requirements', status: 'stale',
        elapsed_ms: Date.now() - startedAt,
      });
      return;
    }
    if (result.state === 'error') {
      await panel.webview.postMessage({ type: 'error', message: result.message });
      logRequirementsEvent(this.output, 'requirements_load.error', {
        correlation_id: flowId, operation: 'list_requirements', status: 'error',
        elapsed_ms: Date.now() - startedAt, error_code: 'requirements_load_failed',
      });
      return;
    }
    let validationStatus = 'unknown';
    let validationMessage = 'No se pudo consultar la validación. Configura la conexión BD del host.';
    try {
      const snapshot = await callHost<RequirementsSnapshot>('snapshot_requirements', locator.project_name ?? '', { change_id: locator.change_id });
      const matches = snapshot.requirements.length === result.rows.length && result.rows.every(row =>
        snapshot.requirements.some(item => item.requirement_id === row.requirement_id && item.version === row.version));
      validationStatus = matches ? snapshot.approval_status : 'unknown';
      validationMessage = matches ? '' : 'Los requisitos han cambiado. Actualiza antes de validar.';
    } catch { /* Keep artifacts visible if the host connection is unavailable. */ }
    if (panel !== this.panel || generation !== this.cascadeGeneration.requirements) return;
      await panel.webview.postMessage({
        validation_status: validationStatus, validation_message: validationMessage,
        type: 'requirements', columns: [...REQUIREMENT_COLUMNS, 'validation_status', 'validation_action'], state: result.state, message: result.message,
        rows: result.rows.map((row) => ({
          ...tableProjection(row),
          requirement_id: row.requirement_id,
          validation_status: validationStatus,
          status: row.status,
          description: row.description,
        })),
    });
    logRequirementsEvent(this.output, 'requirements_load.end', {
      correlation_id: flowId, operation: 'list_requirements', status: result.state,
      count: result.rows.length, elapsed_ms: Date.now() - startedAt,
    });
  }

  private async listSpecifications(requirement_id: string, correlation_id = this.activeCorrelationId): Promise<void> {
    const generation = ++this.cascadeGeneration.specifications;
    this.cascadeGeneration.taskPlans++;
    this.cascadeGeneration.tasks++;
    const panel = this.panel;
    const locator = this.selectedLocator;
    if (!panel || !locator) return;
    const flowId = correlation_id ?? this.client.createCorrelationId();
    const startedAt = Date.now();
    await panel.webview.postMessage({ type: 'cascade_loading', target: 'specifications' });
    try {
      const result = await this.client.listSpecifications(locator, requirement_id, flowId);
      if (!shouldApplyCascadeResponse(generation, this.cascadeGeneration.specifications) || panel !== this.panel) {
        logRequirementsEvent(this.output, 'selection.end', {
          correlation_id: flowId, operation: 'list_specifications', artifact_type: 'requirement',
          status: 'stale', elapsed_ms: Date.now() - startedAt,
        });
        return;
      }
    await panel.webview.postMessage({
      type: 'specifications', columns: SPECIFICATION_COLUMNS,
      rows: result.rows, state: result.state, message: result.message,
      diagnostics: result.diagnostics ?? [],
    });
      const event = result.state === 'error' ? 'selection.error' : 'selection.end';
      logRequirementsEvent(this.output, event, {
        correlation_id: flowId, operation: 'list_specifications', artifact_type: 'requirement',
        status: result.state, count: result.rows.length,
        diagnostics_count: result.diagnostics?.length ?? 0, elapsed_ms: Date.now() - startedAt,
        ...(result.state === 'error' ? { error_code: 'cascade_read_failed' } : {}),
      });
    } catch {
      if (generation !== this.cascadeGeneration.specifications || panel !== this.panel) return;
      await panel.webview.postMessage({ type: 'specifications', columns: [], rows: [], state: 'error', message: 'No se pudo cargar esta sección. Pulsa Actualizar.' });
      logRequirementsEvent(this.output, 'selection.error', {
        correlation_id: flowId, operation: 'list_specifications', artifact_type: 'requirement',
        status: 'error', elapsed_ms: Date.now() - startedAt, error_code: 'cascade_read_failed',
      });
    }
  }

  private async loadDetail(
    artifactType: RequirementArtifactType,
    artifactId: string,
    requestId: number,
    correlation_id = this.activeCorrelationId,
  ): Promise<void> {
    const generation = ++this.detailGeneration;
    const panel = this.panel;
    const locator = this.selectedLocator;
    if (!panel || !locator) return;
    const flowId = correlation_id ?? this.client.createCorrelationId();
    const startedAt = Date.now();
    logRequirementsEvent(this.output, 'detail.start', {
      correlation_id: flowId, operation: 'load_detail', artifact_type: artifactType,
    });
    try {
      let title: string;
      let markdown: string;
      let description: string | undefined;
      let fields: Record<string, unknown>;
      if (artifactType === 'requirement') {
        const artifact = await this.client.getRequirement(locator, artifactId, flowId);
        title = artifact.title;
        description = artifact.description;
        markdown = '';
        fields = { ...artifact };
      } else if (artifactType === 'specification') {
        const artifact = await this.client.getSpecification(locator, artifactId, flowId);
        title = artifact.title;
        markdown = artifact.text_markdown ?? artifact.description;
        fields = { ...artifact };
      } else if (artifactType === 'task_plan') {
        const artifact = await this.client.getTaskPlan(locator, artifactId, flowId);
        title = artifact.title;
        markdown = artifact.text_markdown ?? artifact.objective;
        fields = { ...artifact };
      } else {
        const artifact = await this.client.getTask(locator, artifactId, flowId);
        title = artifact.title;
        markdown = artifact.objective;
        fields = { ...artifact };
      }
      if (generation !== this.detailGeneration || panel !== this.panel) return;
      await panel.webview.postMessage({
        type: 'detail_loaded', request_id: requestId, artifact_type: artifactType,
        artifact_id: artifactId, title, fields,
        ...(description !== undefined ? { description_text: description } : { markdown_html: renderMarkdown(markdown) }),
      });
      logRequirementsEvent(this.output, 'detail.end', {
        correlation_id: flowId, operation: 'load_detail', artifact_type: artifactType,
        status: 'success', count: 1, elapsed_ms: Date.now() - startedAt,
      });
      if (artifactType === 'task_plan' || artifactType === 'task') {
        logRequirementsEvent(this.output, 'selection.end', {
          correlation_id: flowId, operation: 'select_artifact', artifact_type: artifactType,
          status: 'ready', count: 1, elapsed_ms: Date.now() - startedAt,
        });
      }
    } catch (error: unknown) {
      if (generation !== this.detailGeneration || panel !== this.panel) return;
      await panel.webview.postMessage({
        type: 'detail_error', request_id: requestId, artifact_type: artifactType,
        artifact_id: artifactId,
        message: error instanceof Error ? error.message : 'No se pudo cargar el detalle.',
      });
      logRequirementsEvent(this.output, 'detail.error', {
        correlation_id: flowId, operation: 'load_detail', artifact_type: artifactType,
        status: 'error', elapsed_ms: Date.now() - startedAt, error_code: 'detail_load_failed',
      });
      if (artifactType === 'task_plan' || artifactType === 'task') {
        logRequirementsEvent(this.output, 'selection.error', {
          correlation_id: flowId, operation: 'select_artifact', artifact_type: artifactType,
          status: 'error', elapsed_ms: Date.now() - startedAt, error_code: 'detail_load_failed',
        });
      }
    }
  }

  private async listTaskPlans(specification_id: string, correlation_id = this.activeCorrelationId): Promise<void> {
    const generation = ++this.cascadeGeneration.taskPlans;
    const panel = this.panel;
    const locator = this.selectedLocator;
    if (!panel || !locator) return;
    const flowId = correlation_id ?? this.client.createCorrelationId();
    const startedAt = Date.now();
    await panel.webview.postMessage({ type: 'cascade_loading', target: 'task-plans' });
    try {
      const result = await this.client.listTaskPlans(locator, specification_id, flowId);
      if (!shouldApplyCascadeResponse(generation, this.cascadeGeneration.taskPlans) || panel !== this.panel) {
        logRequirementsEvent(this.output, 'selection.end', {
          correlation_id: flowId, operation: 'list_task_plans', artifact_type: 'specification',
          status: 'stale', elapsed_ms: Date.now() - startedAt,
        });
        return;
      }
    await panel.webview.postMessage({
      type: 'task_plans', columns: TASK_PLAN_COLUMNS,
      rows: result.rows, state: result.state, message: result.message,
      diagnostics: result.diagnostics ?? [],
    });
      const event = result.state === 'error' ? 'selection.error' : 'selection.end';
      logRequirementsEvent(this.output, event, {
        correlation_id: flowId, operation: 'list_task_plans', artifact_type: 'specification',
        status: result.state, count: result.rows.length,
        diagnostics_count: result.diagnostics?.length ?? 0, elapsed_ms: Date.now() - startedAt,
        ...(result.state === 'error' ? { error_code: 'cascade_read_failed' } : {}),
      });
    } catch {
      if (generation !== this.cascadeGeneration.taskPlans || panel !== this.panel) return;
      await panel.webview.postMessage({ type: 'task_plans', columns: [], rows: [], state: 'error', message: 'No se pudo cargar esta sección. Pulsa Actualizar.' });
      logRequirementsEvent(this.output, 'selection.error', {
        correlation_id: flowId, operation: 'list_task_plans', artifact_type: 'specification',
        status: 'error', elapsed_ms: Date.now() - startedAt, error_code: 'cascade_read_failed',
      });
    }
  }

  private async listTasks(specification_id: string, correlation_id = this.activeCorrelationId): Promise<void> {
    const generation = ++this.cascadeGeneration.tasks;
    const panel = this.panel;
    const locator = this.selectedLocator;
    if (!panel || !locator) return;
    const flowId = correlation_id ?? this.client.createCorrelationId();
    const startedAt = Date.now();
    await panel.webview.postMessage({ type: 'cascade_loading', target: 'tasks' });
    try {
      const result = await this.client.listTasks(locator, specification_id, undefined, flowId);
      if (!shouldApplyCascadeResponse(generation, this.cascadeGeneration.tasks) || panel !== this.panel) return;
      await panel.webview.postMessage({
        type: 'tasks', columns: TASK_COLUMNS, rows: result.rows, state: result.state,
        message: result.message, diagnostics: result.diagnostics ?? [],
      });
      logRequirementsEvent(this.output, result.state === 'error' ? 'selection.error' : 'selection.end', {
        correlation_id: flowId, operation: 'list_tasks', artifact_type: 'specification',
        status: result.state, count: result.rows.length,
        diagnostics_count: result.diagnostics?.length ?? 0, elapsed_ms: Date.now() - startedAt,
        ...(result.state === 'error' ? { error_code: 'cascade_read_failed' } : {}),
      });
    } catch {
      if (generation !== this.cascadeGeneration.tasks || panel !== this.panel) return;
      await panel.webview.postMessage({ type: 'tasks', columns: [], rows: [], state: 'error', message: 'No se pudo cargar esta sección. Pulsa Actualizar.' });
      logRequirementsEvent(this.output, 'selection.error', {
        correlation_id: flowId, operation: 'list_tasks', artifact_type: 'specification',
        status: 'error', elapsed_ms: Date.now() - startedAt, error_code: 'cascade_read_failed',
      });
    }
  }
}

export { requirementsHtml } from './requirementsCanvas';

export function projectLocatorForWorkspace(folder: vscode.WorkspaceFolder): ProjectLocator {
  return { project_name: folder.name };
}

function boundedString(value: unknown, limit: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= limit;
}
