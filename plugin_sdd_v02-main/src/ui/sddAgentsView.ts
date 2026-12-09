import * as vscode from 'vscode';
import { AgentCatalog, AgentEntry } from '../agents/agentCatalog';
import { AgentFrontmatter, normalizeAgentSavePayload } from '../agents/agentFrontmatter';

const VIEW_ID = 'sdd.agents';

class AgentItem extends vscode.TreeItem {
  public constructor(public readonly entry: AgentEntry) {
    super(entry.parsed?.frontmatter.name || entry.fileName, vscode.TreeItemCollapsibleState.None);
    this.description = `${entry.relativePath} · ${entry.errors.length ? 'inválido' : 'válido'}`;
    this.iconPath = new vscode.ThemeIcon(entry.errors.length ? 'error' : 'pass');
    this.tooltip = entry.errors.length ? entry.errors.join('\n') : 'Frontmatter válido';
    this.command = entry.parsed ? { command: 'sdd.agents.edit', title: 'Editar subagente', arguments: [entry] } : undefined;
  }
}

export class SddAgentsView implements vscode.TreeDataProvider<AgentItem> {
  private readonly changed = new vscode.EventEmitter<void>();
  public readonly onDidChangeTreeData = this.changed.event;
  private readonly catalog = new AgentCatalog();

  public constructor(private readonly onCatalogChanged?: () => void) {}

  public register(context: vscode.ExtensionContext): void {
    const initialization = this.catalog.initialize(context);
    context.subscriptions.push(
      vscode.window.registerTreeDataProvider(VIEW_ID, this),
      vscode.commands.registerCommand('sdd.agents.refresh', () => this.refresh()),
      vscode.commands.registerCommand('sdd.agents.edit', (entry: AgentEntry) => this.edit(entry)),
      vscode.commands.registerCommand('sdd.agents.create', () => this.create()),
      vscode.commands.registerCommand('sdd.agents.migrateLegacy', () => this.migrateLegacy()),
      this.changed,
    );
    void initialization.catch((error: unknown) => {
      void vscode.window.showErrorMessage(`No se pudo inicializar Subagentes SDD: ${error instanceof Error ? error.message : 'error de IO'}`);
      this.refresh();
    });
  }

  public getTreeItem(item: AgentItem): vscode.TreeItem { return item; }
  public async getChildren(): Promise<AgentItem[]> {
    try {
      return (await this.catalog.list()).map((entry) => new AgentItem(entry));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Error de IO desconocido.';
      return [new AgentItem({
        uri: this.catalog.getStorageDirectory(),
        fileName: 'catalog-error',
        relativePath: 'com.github.copilot/agents',
        errors: [message],
      })];
    }
  }
  public refresh(): void { this.changed.fire(); }

  private async edit(entry: AgentEntry): Promise<void> {
    if (!entry.parsed) return;
    await this.openEditor(entry.uri, entry.parsed.frontmatter, entry.parsed.body);
  }

  private async create(): Promise<void> {
    await this.openEditor(undefined, { name: '', description: '', tools: ['read'], agents: ['*'] }, '# Nuevo subagente\n\n');
  }

  private async migrateLegacy(): Promise<void> {
    const candidates = await this.catalog.listLegacyCandidates();
    if (!candidates.length) {
      void vscode.window.showInformationMessage('No hay agentes legados pendientes de migración.');
      return;
    }
    const selected = await vscode.window.showQuickPick(candidates, {
      canPickMany: true,
      title: 'Migrar agentes guardados por versiones anteriores',
      placeHolder: 'Selecciona solo las ediciones que quieras conservar como overlays del SDK',
    });
    if (!selected?.length) return;
    await this.catalog.migrateLegacy(selected);
    this.onCatalogChanged?.();
    this.refresh();
    void vscode.window.showInformationMessage(`${selected.length} agente(s) migrados. Reactiva SDD para usarlos.`);
  }

  private async openEditor(uri: vscode.Uri | undefined, agent: AgentFrontmatter, body: string): Promise<void> {
    const panel = vscode.window.createWebviewPanel('sddAgentEditor', uri ? `Editar ${agent.name}` : 'Nuevo subagente', vscode.ViewColumn.One, { enableScripts: true, retainContextWhenHidden: true });
    panel.webview.html = editorHtml(agent, body);
    panel.webview.onDidReceiveMessage(async (message: unknown) => {
      if (!isSaveMessage(message)) return;
      try {
        const payload = normalizeAgentSavePayload(message);
        if (!payload.valid) throw new Error(`Datos inválidos: ${payload.errors.join(' ')}`);
        const { agent: savedAgent, body: savedBody } = payload.value;
        const target = this.catalog.getOverlayUri(savedAgent.name);
        if (uri && `${savedAgent.name}.agent.md` !== uri.path.split('/').pop()) throw new Error('El nombre no puede cambiarse durante la edición; crea un archivo nuevo.');
        if (uri) await this.catalog.save(target, savedAgent, savedBody, uri);
        else await this.catalog.create(savedAgent, savedBody);
        this.onCatalogChanged?.();
        void vscode.window.showInformationMessage('Subagente guardado como overlay. Reactiva SDD para usarlo en una sesión nueva.');
        panel.dispose();
        this.refresh();
      } catch (error) {
        void vscode.window.showErrorMessage(`No se guardó el subagente: ${error instanceof Error ? error.message : 'error de IO'}`);
      }
    }, undefined, []);
  }
}

function isSaveMessage(message: unknown): message is { type: 'save'; agent: unknown; body: unknown } {
  return typeof message === 'object' && message !== null && (message as { type?: unknown }).type === 'save';
}

function editorHtml(agent: AgentFrontmatter, body: string): string {
  const json = JSON.stringify({ agent, body }).replace(/</g, '\\u003c');
  return `<!doctype html><html><body>
    <h2>Subagente</h2>
    <label>name <input id="name"></label><br><label>description <input id="description"></label><br>
    <label>model <input id="model"></label><br><label>tools (uno por línea)<br><textarea id="tools"></textarea></label><br>
    <label>agents (uno por línea)<br><textarea id="agents"></textarea></label><br>
    <label>Instrucciones Markdown<br><textarea id="body" rows="24" cols="100"></textarea></label><br>
    <button id="save">Guardar</button>
    <script>
      const initial=${json};
      const getField=(id)=>document.getElementById(id);
      const nameField=getField('name'); const descriptionField=getField('description'); const modelField=getField('model');
      const toolsField=getField('tools'); const agentsField=getField('agents'); const bodyField=getField('body'); const saveButton=getField('save');
      if (!(nameField instanceof HTMLInputElement) || !(descriptionField instanceof HTMLInputElement) || !(modelField instanceof HTMLInputElement)
        || !(toolsField instanceof HTMLTextAreaElement) || !(agentsField instanceof HTMLTextAreaElement) || !(bodyField instanceof HTMLTextAreaElement)
        || !(saveButton instanceof HTMLButtonElement)) throw new Error('No se pudo inicializar el formulario de subagente.');
      nameField.value=typeof initial.agent.name==='string' ? initial.agent.name : '';
      descriptionField.value=typeof initial.agent.description==='string' ? initial.agent.description : '';
      modelField.value=typeof initial.agent.model==='string' ? initial.agent.model : '';
      toolsField.value=Array.isArray(initial.agent.tools) ? initial.agent.tools.filter(x=>typeof x==='string').join('\\n') : '';
      agentsField.value=Array.isArray(initial.agent.agents) ? initial.agent.agents.filter(x=>typeof x==='string').join('\\n') : '';
      bodyField.value=typeof initial.body==='string' ? initial.body : '';
      saveButton.onclick=()=>{ const splitLines=(field)=>field.value.split(/\\r?\\n/).map(x=>x.trim()).filter(Boolean); const savedAgent={name:nameField.value,description:descriptionField.value,model:modelField.value,tools:splitLines(toolsField),agents:splitLines(agentsField)}; vscode.postMessage({type:'save',agent:savedAgent,body:bodyField.value}); };
      const vscode=acquireVsCodeApi();
    </script></body></html>`;
}
