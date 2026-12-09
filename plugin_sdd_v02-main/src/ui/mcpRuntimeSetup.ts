import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import * as vscode from 'vscode';
import {
  resolveMcpSddRuntimeConfig,
  resolveMcpSddWorkspaceFallback,
  validateMcpSddRepoPath,
  validateMcpSddRuntimeSelection,
} from '../mcp/mcpSddRuntimeContract';
import { McpRuntimeHealthTool } from '../tools/mcpRuntimeHealthTool';

const CONFIGURE_COMMAND = 'sdd.configureMcpRuntime';
const PREFLIGHT_COMMAND = 'sdd.runMcpRuntimePreflight';
const REFRESH_COMMAND = 'sdd.mcpRuntime.refresh';
const MCP_RUNTIME_VIEW_ID = 'sdd.mcpRuntime';
const MCP_SDD_ROOT_SETTING = 'mcpSdd.repoPath';
const PYTHON_COMMAND_SETTING = 'mcpSdd.pythonCommand';

interface RuntimeSetupTreeItem {
  readonly label: string;
  readonly description?: string;
  readonly tooltip?: string;
  readonly icon: string;
  readonly command?: string;
}

interface RuntimeHealthEnvelope {
  readonly ok?: boolean;
  readonly blockers?: readonly string[];
  readonly metadata?: {
    readonly runtime?: {
      readonly correlation_id?: string;
      readonly checked_at?: string;
      readonly execution_status?: 'completed' | 'not_started' | 'unconfirmed';
      readonly health?: {
        readonly database_status?: string;
        readonly access?: {
          readonly blocked_reason?: string | null;
        };
      };
    };
  };
}

export function registerMcpRuntimeSetup(
  context: vscode.ExtensionContext,
  healthTool: McpRuntimeHealthTool,
  output: vscode.OutputChannel,
): void {
  const view = new McpRuntimeSetupView();
  context.subscriptions.push(
    vscode.window.registerTreeDataProvider(MCP_RUNTIME_VIEW_ID, view),
    vscode.commands.registerCommand(CONFIGURE_COMMAND, () => configureRuntime(healthTool, output, view)),
    vscode.commands.registerCommand(PREFLIGHT_COMMAND, () => runPreflight(healthTool, output, view)),
    vscode.commands.registerCommand(REFRESH_COMMAND, () => view.refresh()),
  );
}

class McpRuntimeSetupView implements vscode.TreeDataProvider<RuntimeSetupTreeItem> {
  private readonly changed = new vscode.EventEmitter<RuntimeSetupTreeItem | undefined>();
  public readonly onDidChangeTreeData = this.changed.event;
  private preflightStatus = 'Sin ejecutar';
  private preflightTooltip = 'Resultado de la última comprobación estricta de catálogo y PostgreSQL.';
  private preflightRunning = false;

  public getTreeItem(node: RuntimeSetupTreeItem): vscode.TreeItem {
    const item = new vscode.TreeItem(node.label, vscode.TreeItemCollapsibleState.None);
    item.description = node.description;
    item.tooltip = node.tooltip;
    item.iconPath = new vscode.ThemeIcon(node.icon);
    if (node.command) {
      item.command = { command: node.command, title: node.label };
    }
    return item;
  }

  public async getChildren(element?: RuntimeSetupTreeItem): Promise<RuntimeSetupTreeItem[]> {
    if (element) return [];

    const configuration = vscode.workspace.getConfiguration('pluginSddV02');
    const runtimeConfig = resolveMcpSddWorkspaceFallback(
      resolveMcpSddRuntimeConfig(configuration),
      vscode.workspace.workspaceFolders ?? [],
    );
    const repoPath = runtimeConfig.repoPath ?? '';
    const pythonCommand = runtimeConfig.pythonCommand;
    const missingEntries = validateMcpSddRepoPath(repoPath);
    const configured = missingEntries.length === 0;
    return [
      {
        label: 'Estado de configuración',
        description: configured ? 'Raíz válida' : 'Pendiente',
        tooltip: configured ? 'La raíz seleccionada contiene el proyecto MCP-SDD.' : 'Selecciona una raíz válida del repositorio MCP-SDD.',
        icon: configured ? 'pass-filled' : 'warning',
      },
      {
        label: 'Raíz MCP-SDD',
        description: repoPath || 'No configurada',
        tooltip: configured ? repoPath : `Configura una raíz válida${missingEntries.length ? `. Faltan: ${missingEntries.join(', ')}` : ''}.`,
        icon: 'folder-opened',
      },
      {
        label: 'Python',
        description: pythonCommand,
        tooltip: 'Comando o intérprete configurado para ejecutar MCP-SDD.',
        icon: 'terminal',
      },
      {
        label: 'Preflight',
        description: this.preflightStatus,
        tooltip: this.preflightTooltip,
        icon: this.preflightStatus.startsWith('Completado · OK') ? 'pass-filled'
          : this.preflightStatus.startsWith('Completado · Bloqueado')
            || this.preflightStatus.startsWith('No confirmado') ? 'error'
              : this.preflightStatus.startsWith('En curso') ? 'sync'
                : 'shield',
      },
      {
        label: 'Configurar runtime MCP-SDD',
        tooltip: 'Selecciona la raíz del repositorio y el intérprete Python.',
        icon: 'settings-gear',
        command: CONFIGURE_COMMAND,
      },
      {
        label: 'Ejecutar preflight MCP-SDD',
        tooltip: 'Ejecuta el health gate de solo lectura; no crea artefactos SDD.',
        icon: 'play',
        command: PREFLIGHT_COMMAND,
      },
    ];
  }

  public setPreflightStatus(status: string): void {
    this.preflightRunning = false;
    this.preflightStatus = status;
    this.preflightTooltip = status;
    this.refresh();
  }

  public beginPreflight(correlationId: string): boolean {
    if (this.preflightRunning) return false;
    this.preflightRunning = true;
    this.preflightStatus = `En curso · ${correlationId}`;
    this.preflightTooltip = 'Invocación del health gate iniciada; esperando el resultado real.';
    this.refresh();
    return true;
  }

  public completePreflight(status: string, details: string): void {
    this.preflightRunning = false;
    this.preflightStatus = status;
    this.preflightTooltip = details;
    this.refresh();
  }

  public refresh(): void {
    this.changed.fire(undefined);
  }
}

async function configureRuntime(
  healthTool: McpRuntimeHealthTool,
  output: vscode.OutputChannel,
  view: McpRuntimeSetupView,
): Promise<void> {
  const folders = await vscode.window.showOpenDialog({
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    openLabel: 'Usar raíz MCP-SDD',
    title: 'Selecciona la raíz del repositorio mcp_sdd',
  });
  const repoPath = folders?.[0]?.fsPath;
  if (!repoPath) return;

  const missingEntries = validateMcpSddRepoPath(repoPath);
  if (missingEntries.length > 0) {
    await vscode.window.showErrorMessage(
      `La carpeta no parece ser la raíz de mcp_sdd. Faltan: ${missingEntries.join(', ')}.`,
    );
    return;
  }

  const configuration = vscode.workspace.getConfiguration('pluginSddV02');
  const currentPythonCommand = configuration.get<string>(PYTHON_COMMAND_SETTING, 'python');
  const pythonCommand = await vscode.window.showInputBox({
    title: 'Intérprete Python de MCP-SDD',
    prompt: 'Introduce python o la ruta absoluta al intérprete del entorno MCP-SDD.',
    value: currentPythonCommand,
    validateInput: (value) => value.trim() ? undefined : 'Indica un comando o ruta de Python.',
  });
  if (pythonCommand === undefined) return;

  const previousRepoPath = configuration.get<string>(MCP_SDD_ROOT_SETTING, '');
  try {
    await configuration.update(MCP_SDD_ROOT_SETTING, repoPath, vscode.ConfigurationTarget.Global);
    await configuration.update(PYTHON_COMMAND_SETTING, pythonCommand.trim(), vscode.ConfigurationTarget.Global);
  } catch {
    try {
      await configuration.update(MCP_SDD_ROOT_SETTING, previousRepoPath, vscode.ConfigurationTarget.Global);
    } catch {
      output.appendLine('[MCP-SDD] Failed to restore the previous runtime path.');
    }
    await vscode.window.showErrorMessage('No se pudo guardar la configuración del runtime MCP-SDD.');
    return;
  }

  const runtimeConfig = resolveMcpSddRuntimeConfig(configuration);
  const selectionErrors = validateMcpSddRuntimeSelection(runtimeConfig, repoPath, pythonCommand.trim());
  view.setPreflightStatus('Pendiente');
  if (selectionErrors.length > 0) {
    const message = `No se lanzó el preflight: ${selectionErrors.join(', ')}. Alinea repoPath, pythonCommand y la entrada servers con id mcp-sdd.`;
    output.appendLine(`[MCP-SDD] ${message}`);
    await vscode.window.showWarningMessage(message);
    return;
  }

  output.appendLine('[MCP-SDD] Runtime path and Python command saved at user scope.');
  await runPreflight(healthTool, output, view);
}

function sanitizeBlockedReason(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const safeReasons = value.split(';').map((reason) => reason.trim()).filter((reason) =>
    reason === 'workspace_inaccessible'
    || reason === 'access_not_evaluated'
    || /^missing_tools:[A-Za-z0-9_:,-]+$/u.test(reason));
  return safeReasons.length ? [...new Set(safeReasons)].join(';') : undefined;
}

async function runPreflight(
  healthTool: McpRuntimeHealthTool,
  output: vscode.OutputChannel,
  view: McpRuntimeSetupView,
): Promise<void> {
  const configuration = vscode.workspace.getConfiguration('pluginSddV02');
  const runtimeConfig = resolveMcpSddWorkspaceFallback(
    resolveMcpSddRuntimeConfig(configuration),
    vscode.workspace.workspaceFolders ?? [],
  );
  const repoPath = runtimeConfig.repoPath ?? '';
  const missingEntries = validateMcpSddRepoPath(repoPath);
  if (missingEntries.length > 0) {
    view.setPreflightStatus('Sin configuración');
    await vscode.window.showWarningMessage(
      'Configura primero una raíz mcp_sdd válida con “SDD: Configurar runtime MCP-SDD”.',
    );
    return;
  }

  const selectionErrors = validateMcpSddRuntimeSelection(
    runtimeConfig,
    repoPath,
    runtimeConfig.pythonCommand,
  );
  if (selectionErrors.length > 0) {
    view.setPreflightStatus('Configuración en conflicto');
    const message = `No se lanzó el preflight: ${selectionErrors.join(', ')}. Alinea repoPath, pythonCommand y la entrada servers con id mcp-sdd.`;
    output.appendLine(`[MCP-SDD] ${message}`);
    await vscode.window.showWarningMessage(message);
    return;
  }

  const correlationId = `panel-${randomUUID()}`;
  if (!view.beginPreflight(correlationId)) {
    await vscode.window.showWarningMessage('Ya hay un preflight MCP-SDD en curso.');
    return;
  }

  const cancellation = new vscode.CancellationTokenSource();
  try {
    const workspaceProjectName = vscode.workspace.workspaceFolders?.[0]?.name.trim();
    const projectName = workspaceProjectName || path.basename(repoPath);
    const result = await healthTool.invoke({
      toolInvocationToken: undefined,
      input: {
        project_name: projectName,
        local_path: repoPath,
        phase: 'preflight',
        agent: 'agent_plugin_sdd',
        actor: 'developer-host-manual',
        correlation_id: correlationId,
        operation: 'read',
      },
    }, cancellation.token);
    const serialized = (result.content as readonly vscode.LanguageModelTextPart[])
      .map((part) => part.value)
      .join('');
    const envelope = JSON.parse(serialized) as RuntimeHealthEnvelope;
    const runtime = envelope.metadata?.runtime;
    if (!runtime || runtime.correlation_id !== correlationId) {
      throw new Error('Health gate execution metadata was not returned.');
    }
    const diagnosticReason = envelope.ok === false
      ? sanitizeBlockedReason(runtime.health?.access?.blocked_reason)
      : undefined;
    const diagnosticSuffix = diagnosticReason ? `; blocked_reason=${diagnosticReason}` : '';
    if (runtime.execution_status === 'not_started') {
      const blockers = envelope.blockers?.length ? envelope.blockers.join(', ') : 'none';
      const summary = `Gate no ejecutado; blockers=${blockers}${diagnosticSuffix}; correlation_id=${correlationId}`;
      output.appendLine(`[MCP-SDD preflight] ${summary}`);
      view.completePreflight(`No ejecutado · ${blockers}`, summary);
      await vscode.window.showWarningMessage(`No se ejecutó el preflight MCP-SDD. ${summary}`);
      return;
    }
    if (runtime.execution_status !== 'completed' || !runtime.checked_at) {
      throw new Error('Health gate probe completion was not confirmed.');
    }
    const databaseStatus = runtime.health?.database_status ?? 'unverified';
    const blockers = envelope.blockers?.length ? envelope.blockers.join(', ') : 'none';
    const summary = `Gate ejecutado; ok=${envelope.ok === true}; PostgreSQL=${databaseStatus}; blockers=${blockers}${diagnosticSuffix}; correlation_id=${correlationId}; checked_at=${runtime.checked_at}`;
    output.appendLine(`[MCP-SDD preflight] ${summary}`);
    view.completePreflight(envelope.ok === true
      ? `Completado · OK · PostgreSQL ${databaseStatus}`
      : `Completado · Bloqueado · PostgreSQL ${databaseStatus}`, summary);

    if (envelope.ok === true) {
      await vscode.window.showInformationMessage(`Preflight MCP-SDD correcto. ${summary}`);
    } else {
      await vscode.window.showWarningMessage(`Preflight MCP-SDD bloqueado. ${summary}`);
    }
  } catch (error) {
    const errorType = error instanceof Error ? error.name : 'unknown';
    const failure = `No se pudo confirmar la ejecución del gate; correlation_id=${correlationId}; error_type=${errorType}`;
    output.appendLine(`[MCP-SDD preflight] ${failure}`);
    view.completePreflight(`No confirmado · ${correlationId}`, failure);
    await vscode.window.showErrorMessage(
      `No se pudo confirmar el resultado del preflight MCP-SDD (${correlationId}). Revisa Output: plugin_sdd_v02.`,
    );
  } finally {
    cancellation.dispose();
  }
}
