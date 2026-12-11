import * as vscode from 'vscode';
import { SddChatParticipant } from './chat/sddParticipant';
import { CredentialInjectionBridge } from './secrets/credentialInjectionBridge';
import { SecretManager } from './secrets/secretManager';
import {
  PREPARE_CREDENTIAL_INJECTION_TOOL_NAME,
  PrepareCredentialInjectionTool,
} from './tools/prepareCredentialInjectionTool';
import { EnterpriseCredentialsView } from './ui/enterpriseCredentialsView';
import { SddAgentsView } from './ui/sddAgentsView';
import { AgentLogStore } from './storage/agentLogStore';
import { AgentLogView } from './ui/agentLogView';
import { AgentLogLauncherView } from './ui/agentLogLauncherView';
import {
  GET_ALL_AGENT_RECORDS_TOOL_NAME,
  GetAllAgentRecordsTool,
  WRITE_AGENT_RECORD_TOOL_NAME,
  WriteAgentRecordTool,
} from './tools/agentLogTools';
import { MCP_RUNTIME_HEALTH_TOOL_NAME, McpRuntimeHealthTool } from './tools/mcpRuntimeHealthTool';
import { HOST_ACCESS_AUDIT_TOOL_NAME, HostAccessAuditTool } from './tools/hostAccessAuditTool';
import { createRequirementsLauncher } from './ui/requirementsLauncherView';
import { registerMcpRuntimeSetup } from './ui/mcpRuntimeSetup';
import { SddSessionController } from './runtime/sddSessionController';
import { registerMcpSddProvider } from './mcp/vscodeMcpProvider';
import { AgentSessionsView } from './ui/agentSessionsView';
import { createDefaultRequirementsClient } from './mcp/requirementsMcpClient';
import { callHost, type RequirementsSnapshot, registerHostApprovals } from './ui/hostApprovals';
import { generateApprovedSpecifications } from './runtime/approvedSpecifications';
import { generateApprovedTests } from './runtime/approvedTests';
import { generateApprovedTaskPlan, type ValidatedSpecification } from './runtime/approvedTaskPlans';
import { registerExecutionCommands } from './ui/executionCommands';

let activeRuntime: SddSessionController | undefined;
let activeAgentLogStore: AgentLogStore | undefined;

export function activate(context: vscode.ExtensionContext): void {
  const output = vscode.window.createOutputChannel('plugin_sdd_v02');
  output.appendLine('[SDD] Extension activated');

  const secretManager = new SecretManager(context.secrets);
  const credentialBridge = new CredentialInjectionBridge(secretManager);
  const credentialsView = new EnterpriseCredentialsView(secretManager);
  const databasePath = vscode.Uri.joinPath(context.globalStorageUri, 'storage', 'plugin_sdd.db').fsPath;
  const agentLogStore = new AgentLogStore(databasePath);
  const runtime = new SddSessionController(context, output, agentLogStore);
  activeRuntime = runtime;
  const sessionsView = new AgentSessionsView(runtime.activity);
  sessionsView.register(context);
  activeAgentLogStore = agentLogStore;
  const agentsView = new SddAgentsView(() => runtime.markStale('Se editó el catálogo de agentes.'));
  const agentLogView = new AgentLogView(agentLogStore);
  const agentLogLauncherView = new AgentLogLauncherView();
  const requirementsLauncherView = createRequirementsLauncher(context, output);
  registerMcpSddProvider(context, output);
  const participant = new SddChatParticipant(agentLogStore, runtime);
  const disposable = participant.register();
  const enableHarness = vscode.commands.registerCommand('sdd.harness.enable', async () => {
    try {
      const status = await runtime.enableExplicit();
      if (status.enabled && runtime.isHostLifecycleCycleCurrent(runtime.captureHostLifecycleCycle())) {
        await vscode.commands.executeCommand('setContext', 'pluginSddV02.runtimeEnabled', true);
      }
      vscode.window.showInformationMessage(`SDD activo en ${status.workspace}: ${status.agents.length} agentes y ${status.skills.length} skills disponibles.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      output.appendLine(`[SDD] Activación fallida: ${message}`);
      vscode.window.showErrorMessage(`No se pudo activar SDD: ${message}`);
    }
  });
  const disableHarness = vscode.commands.registerCommand('sdd.harness.disable', async () => {
    await runtime.disable();
    await vscode.commands.executeCommand('setContext', 'pluginSddV02.runtimeEnabled', false);
    vscode.window.showInformationMessage('Modo SDD desactivado.');
  });
  const showHarnessStatus = vscode.commands.registerCommand('sdd.harness.status', () => {
    const status = runtime.getStatus();
    output.appendLine(`[SDD] Estado: ${JSON.stringify(status)}`);
    output.show(true);
  });
  void vscode.commands.executeCommand('setContext', 'pluginSddV02.runtimeEnabled', false);
  const credentialInjectionTool = vscode.lm.registerTool(
    PREPARE_CREDENTIAL_INJECTION_TOOL_NAME,
    new PrepareCredentialInjectionTool(credentialBridge),
  );
  const writeAgentRecordTool = vscode.lm.registerTool(
    WRITE_AGENT_RECORD_TOOL_NAME,
    new WriteAgentRecordTool(agentLogStore),
  );
  const getAllAgentRecordsTool = vscode.lm.registerTool(
    GET_ALL_AGENT_RECORDS_TOOL_NAME,
    new GetAllAgentRecordsTool(agentLogStore),
  );
  const mcpRuntimeHealthHandler = new McpRuntimeHealthTool();
  const mcpRuntimeHealthTool = vscode.lm.registerTool(
    MCP_RUNTIME_HEALTH_TOOL_NAME,
    mcpRuntimeHealthHandler,
  );
  const hostAccessAuditTool = vscode.lm.registerTool(
    HOST_ACCESS_AUDIT_TOOL_NAME,
    new HostAccessAuditTool(),
  );
  registerMcpRuntimeSetup(context, mcpRuntimeHealthHandler, output);
  const planning = new Set<string>();
  const planSpecifications = async (locator: { project_name: string; change_id: string }, ids: string[], expectedVersion?: number) => {
    const key = `${locator.project_name}:${locator.change_id}`;
    const lifecycleCycle = runtime.captureHostLifecycleCycle();
    const assertCycle = () => {
      if (!runtime.isHostLifecycleCycleCurrent(lifecycleCycle)) throw new Error('El host canceló la planificación en curso.');
    };
    assertCycle();
    if (planning.has(key)) throw new Error('Ya se está planificando este cambio. Consulta Sesiones de agentes.');
    planning.add(key);
    const activityKey = `planning-execution:${key}`;
    runtime.activity.start(activityKey, `Planificación y ejecución · ${locator.project_name}`);
    runtime.activity.update(activityKey, 'running', 'Validando specs y preparando tareas atómicas');
    const client = createDefaultRequirementsClient(vscode.workspace.getConfiguration('pluginSddV02'), output,
      projectName => vscode.workspace.workspaceFolders?.find(folder => folder.name === projectName)?.uri.fsPath
        ?? runtime.getStatus().workspace);
    try {
      sessionsView.open();
      for (const id of ids) {
        assertCycle();
        const detail = await client.getSpecification(locator, id);
        assertCycle();
        const spec = await callHost<ValidatedSpecification>('validate_specification', locator.project_name,
          { change_id: locator.change_id, specification_id: id, expected_version: expectedVersion ?? detail.current_version });
        assertCycle();
        await generateApprovedTaskPlan(runtime, locator, spec, () => callHost('verify_task_plans', locator.project_name,
          { change_id: locator.change_id, specification_id: id, expected_specification_digest: spec.specification_digest }));
        assertCycle();
        const currentSpec = await client.getSpecification(locator, id);
        assertCycle();
        await generateApprovedTests(runtime, locator, id, () => callHost('verify_test_catalog', locator.project_name,
          { change_id: locator.change_id, specification_id: id }), currentSpec.metadata_json);
        assertCycle();
      }
      assertCycle();
      const state = await runtime.runApprovedTasks(locator.project_name, locator.change_id);
      assertCycle();
      output.appendLine(`[SDD] Ejecución: ${state.status} ${state.reason ?? ''}`);
      if (state.status !== 'completed') throw new Error(`Tareas conservadas; ejecución ${state.status}: ${state.reason ?? 'consulta el scheduler'}`);
      runtime.activity.update(activityKey, 'completed', 'Tareas validadas por el host · pendiente aceptación final');
      vscode.window.showInformationMessage('Planes y tareas verificados. Ejecución completada; pendiente aceptación final.');
    } catch (error) {
      if (runtime.isHostLifecycleCycleCurrent(lifecycleCycle)) {
        runtime.activity.update(activityKey, 'blocked', error instanceof Error ? error.message : String(error));
      }
      throw error;
    } finally { await client.dispose(); planning.delete(key); }
  };
  context.subscriptions.push(vscode.commands.registerCommand('sdd.specifications.validate', async (input: unknown) => {
    try {
      if (!input || typeof input !== 'object') throw new Error('Selecciona una spec en el Canvas.');
      const value = input as Record<string, unknown>;
      if (typeof value.project_name !== 'string' || typeof value.change_id !== 'string' || typeof value.specification_id !== 'string'
        || !Number.isSafeInteger(value.expected_version) || Number(value.expected_version) < 1) throw new Error('Localizador de spec inválido.');
      await planSpecifications({ project_name: value.project_name, change_id: value.change_id }, [value.specification_id], Number(value.expected_version));
    } catch (error) {
      output.appendLine(`[SDD planificación] ${String(error)}`);
      vscode.window.showErrorMessage(`SDD: ${error instanceof Error ? error.message : String(error)}`);
    }
  }));
  registerHostApprovals(context, () => runtime.currentExecutionConfiguration(), async (snapshot, eventId) => {
    output.appendLine(`[SDD] Generando specs de ${snapshot.change_key}. Evento: ${eventId}`);
    sessionsView.open();
    const response = await generateApprovedSpecifications(runtime, snapshot, eventId, async () => {
      const current = await callHost<RequirementsSnapshot>('snapshot_requirements', snapshot.project_name, { change_id: snapshot.change_id });
      const versions = (value: RequirementsSnapshot) => JSON.stringify(value.requirements.map(r => [r.requirement_id, r.version]).sort());
      if (current.approval_status !== 'approved' || versions(current) !== versions(snapshot)) {
        throw new Error('La aprobación o las versiones de requisitos cambiaron durante la generación.');
      }
      const settings = vscode.workspace.getConfiguration('pluginSddV02');
      const client = createDefaultRequirementsClient(settings, output, projectName =>
        vscode.workspace.workspaceFolders?.find(folder => folder.name === projectName)?.uri.fsPath
          ?? runtime.getStatus().workspace);
      try {
        const ids = new Set<string>();
        const locator = { project_name: snapshot.project_name, change_id: snapshot.change_id };
        for (const requirement of snapshot.requirements) {
          const specs = await client.listSpecifications(locator, requirement.requirement_id);
          if (specs.state !== 'ready' || !specs.rows.length) throw new Error(`Sin specs verificadas para ${requirement.requirement_key}: ${specs.message ?? specs.diagnostics?.join(', ') ?? specs.state}`);
          for (const spec of specs.rows) {
            const detail = await client.getSpecification(locator, spec.specification_id);
            if (!(detail.text_markdown?.trim() || detail.description?.trim()) || !detail.requirement_ids.includes(requirement.requirement_id)) {
              throw new Error(`La spec ${spec.spec_key} no tiene contenido o asociación verificable.`);
            }
            ids.add(spec.specification_id);
          }
        }
        return [...ids];
      } finally { await client.dispose(); }
    }, ids => planSpecifications({ project_name: snapshot.project_name, change_id: snapshot.change_id }, ids));
    output.appendLine(response);
    vscode.window.showInformationMessage('Flujo SDD verificado. Consulta Sesiones de agentes y el Canvas.');
  });
  registerExecutionCommands(context, runtime, output);
  credentialsView.register(context);
  agentsView.register(context);
  agentLogView.register(context);
  agentLogLauncherView.register(context);
  requirementsLauncherView.register(context);
  context.subscriptions.push(
    disposable,
    enableHarness,
    disableHarness,
    showHarnessStatus,
    credentialInjectionTool,
    writeAgentRecordTool,
    getAllAgentRecordsTool,
    mcpRuntimeHealthTool,
    hostAccessAuditTool,
    output,
    { dispose: () => credentialBridge.dispose() },
  );

  output.appendLine('[SDD] Chat participant registered: @sdd');
  output.appendLine(`[SDD] Language model tool registered: ${PREPARE_CREDENTIAL_INJECTION_TOOL_NAME}`);
  output.appendLine(`[SDD] Language model tools registered: ${WRITE_AGENT_RECORD_TOOL_NAME}, ${GET_ALL_AGENT_RECORDS_TOOL_NAME}`);
  output.appendLine(`[SDD] Language model tool registered: ${MCP_RUNTIME_HEALTH_TOOL_NAME}`);
  output.appendLine(`[SDD] Language model tool registered: ${HOST_ACCESS_AUDIT_TOOL_NAME}`);
}

export async function deactivate(): Promise<void> {
  try { await activeRuntime?.disable(); }
  finally {
    await activeAgentLogStore?.dispose();
    activeRuntime = undefined;
    activeAgentLogStore = undefined;
  }
}
