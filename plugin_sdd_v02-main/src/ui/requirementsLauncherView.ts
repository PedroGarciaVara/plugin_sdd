import * as vscode from 'vscode';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  createDefaultRequirementsClient,
  ProjectNotRegisteredError,
  type ChangeRow,
  type ProjectLocator,
  type RequirementsMcpClient,
} from '../mcp/requirementsMcpClient';
import { REQUIREMENTS_COMMAND, SddRequirementsView, projectLocatorForWorkspace } from './sddRequirementsView';
import { logRequirementsEvent, type RequirementsLogSink } from './requirementsTelemetry';

const VIEW_ID = 'sdd.requirements';

class RequirementsItem extends vscode.TreeItem {
  public constructor(
    label: string,
    public readonly locator?: ProjectLocator,
    enabled = false,
  ) {
    super(label, vscode.TreeItemCollapsibleState.None);
    this.contextValue = enabled ? 'sddRequirementsEnabled' : 'sddRequirementsDisabled';
    this.iconPath = new vscode.ThemeIcon(locator ? 'folder-opened' : 'list-unordered');
    if (locator && enabled) this.command = { command: REQUIREMENTS_COMMAND, title: 'Abrir Flujo SDD', arguments: [locator] };
  }
}

export class RequirementsLauncherView implements vscode.TreeDataProvider<RequirementsItem> {
  private readonly changes = new vscode.EventEmitter<void>();
  private candidates: ProjectLocator[] = [];
  private selected: ProjectLocator | undefined;
  private selectedChangeKey: string | undefined;
  private error: string | undefined;
  public readonly onDidChangeTreeData = this.changes.event;
  private readonly requirementsView: SddRequirementsView;

  public constructor(
    private readonly client: RequirementsMcpClient,
    private readonly output?: RequirementsLogSink,
  ) {
    this.requirementsView = new SddRequirementsView(client, output);
  }

  public register(context: vscode.ExtensionContext): void {
    context.subscriptions.push(
      vscode.window.registerTreeDataProvider(VIEW_ID, this),
      vscode.commands.registerCommand('sdd.requirements.refresh', () => void this.refresh()),
      vscode.commands.registerCommand('sdd.requirements.selectProject', (locator?: ProjectLocator) => void this.select(locator)),
      this.changes,
      { dispose: () => { void this.client.dispose(); } },
    );
    this.requirementsView.register(context);
    void this.refresh();
  }

  public getTreeItem(item: RequirementsItem): vscode.TreeItem { return item; }

  public getChildren(): RequirementsItem[] {
    if (this.error) return [new RequirementsItem(`Error: ${this.error}`)];
    if (!this.candidates.length) return [new RequirementsItem('No hay proyecto MCP-SDD resoluble')];
    const selectedLabel = this.selected
      ? `Proyecto: ${this.projectLabel(this.selected)}`
      : 'Seleccionar proyecto';
    const projectItem = new RequirementsItem(selectedLabel, this.selected, false);
    projectItem.command = { command: 'sdd.requirements.selectProject', title: 'Seleccionar proyecto' };
    const flowItem = new RequirementsItem(
      this.selectedChangeKey ? `Flujo SDD · ${this.selectedChangeKey}`
        : 'Flujo SDD (selecciona un cambio)',
      this.selected, Boolean(this.selected?.change_id),
    );
    if (this.selected && !this.selected.change_id) {
      flowItem.command = { command: 'sdd.requirements.selectProject', title: 'Seleccionar cambio', arguments: [this.selected] };
    }
    return [projectItem, flowItem];
  }

  public async refresh(): Promise<void> {
    this.error = undefined;
    this.candidates = [];
    this.selected = undefined;
    this.selectedChangeKey = undefined;
    const folders = vscode.workspace.workspaceFolders ?? [];
    this.candidates = folders.map(projectLocatorForWorkspace);
    this.selected = this.candidates.find((candidate) => candidate.project_name === 'plugin_sdd_v02')
      ?? this.candidates.find((candidate) => candidate.project_name === 'mcp_sdd')
      ?? this.candidates[0];
    this.changes.fire();
  }

  public async select(locator?: ProjectLocator): Promise<void> {
    const correlation_id = this.client.createCorrelationId();
    const startedAt = Date.now();
    logRequirementsEvent(this.output, 'project_selection.start', { correlation_id, operation: 'select_project' });
    if (!locator) {
      const picked = await vscode.window.showQuickPick(
        this.candidates.map((candidate) => ({
          label: this.projectLabel(candidate),
          locator: candidate,
        })),
        { placeHolder: 'Selecciona un proyecto para consultar sus requerimientos' },
      );
      if (!picked) {
        logRequirementsEvent(this.output, 'project_selection.end', {
          correlation_id, operation: 'select_project', status: 'cancelled', elapsed_ms: Date.now() - startedAt,
        });
        return;
      }
      locator = picked.locator;
    }
    const candidate = this.candidates.find((item) => item.project_name === locator.project_name);
    if (!candidate) return;
    try {
      const changes = await this.client.listChanges(candidate, correlation_id);
      let selectedChange: ChangeRow | undefined = changes.length === 1 ? changes[0] : undefined;
      if (changes.length > 1) {
        const picked = await vscode.window.showQuickPick(
          changes.map((change) => ({
            label: `${change.change_key}: ${change.title}`,
            description: change.status,
            change,
          })),
          { placeHolder: 'Selecciona el cambio SDD' },
        );
        selectedChange = picked?.change;
      }
      if (changes.length > 0 && !selectedChange) return;
      this.selected = selectedChange ? { ...candidate, change_id: selectedChange.change_id } : candidate;
      this.selectedChangeKey = selectedChange?.change_key;
      this.changes.fire();
      if (selectedChange) this.requirementsView.open(this.selected, correlation_id);
      else this.requirementsView.open(candidate, correlation_id,
        'El proyecto está registrado, pero todavía no tiene cambios SDD. Define con Copilot el primer cambio y sus requisitos.');
    } catch (error) {
      if (error instanceof ProjectNotRegisteredError) {
        this.selected = candidate;
        this.selectedChangeKey = undefined;
        this.changes.fire();
        this.requirementsView.open(candidate, correlation_id,
          'Este proyecto todavía no está registrado en MCP-SDD. Inicia el proyecto con Copilot y define el primer cambio y sus requisitos.');
        logRequirementsEvent(this.output, 'project_selection.end', {
          correlation_id, operation: 'select_project', status: 'setup_required', elapsed_ms: Date.now() - startedAt,
        });
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      vscode.window.showErrorMessage(`No se pudieron listar los cambios SDD: ${message}`);
      logRequirementsEvent(this.output, 'project_selection.end', {
        correlation_id, operation: 'select_change', status: 'error', elapsed_ms: Date.now() - startedAt,
      });
      return;
    }
    logRequirementsEvent(this.output, 'project_selection.end', {
      correlation_id, operation: 'select_project', status: this.selected ? 'selected' : 'not_found',
      elapsed_ms: Date.now() - startedAt,
    });
  }

  private projectLabel(locator: ProjectLocator): string {
    return locator.project_name;
  }
}

export function createRequirementsLauncher(
  context: vscode.ExtensionContext,
  output?: RequirementsLogSink,
): RequirementsLauncherView {
  const configuration = vscode.workspace.getConfiguration('pluginSddV02');
  const workspaceFolders = vscode.workspace.workspaceFolders ?? [];
  const runtimeWorkspace = workspaceFolders.find((folder) => folder.name === 'mcp_sdd');
  const discoveredRuntimePath = discoverRuntimeRepoPath(context, workspaceFolders, runtimeWorkspace);
  return new RequirementsLauncherView(createDefaultRequirementsClient({
    get: <T>(section: string, defaultValue: T) => {
      const configured = configuration.get(section, defaultValue);
      if (section === 'mcpSdd.repoPath' && (!configured || configured === defaultValue)) {
        return (discoveredRuntimePath ?? configured) as T;
      }
      return configured;
    },
  }, output, (projectName: string) => {
    const folder = (vscode.workspace.workspaceFolders ?? []).find((candidate) => candidate.name === projectName);
    if (folder) return folder.uri.fsPath;
    return path.basename(discoveredRuntimePath ?? '') === projectName ? discoveredRuntimePath : undefined;
  }), output);
}

function discoverRuntimeRepoPath(
  context: vscode.ExtensionContext,
  workspaceFolders: readonly vscode.WorkspaceFolder[],
  runtimeWorkspace: vscode.WorkspaceFolder | undefined,
): string | undefined {
  const candidates = [
    runtimeWorkspace?.uri.fsPath,
    ...workspaceFolders.map((folder) => path.join(path.dirname(folder.uri.fsPath), 'mcp_sdd')),
    path.join(path.dirname(context.extensionPath), 'mcp_sdd'),
  ].filter((candidate): candidate is string => Boolean(candidate));
  return candidates.find((candidate) => fs.existsSync(path.join(candidate, 'pyproject.toml')));
}
