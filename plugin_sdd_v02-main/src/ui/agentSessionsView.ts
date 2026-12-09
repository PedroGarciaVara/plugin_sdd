import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';
import { AgentActivityStore } from '../runtime/agentActivity';

export class AgentSessionsView implements vscode.TreeDataProvider<vscode.TreeItem> {
  private panel?: vscode.WebviewPanel;
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;
  constructor(private readonly activity: AgentActivityStore) {}
  register(context: vscode.ExtensionContext): void {
    context.subscriptions.push(this.changed,
      vscode.window.registerTreeDataProvider('sdd.sessions', this),
      vscode.commands.registerCommand('sdd.sessions.open', () => this.open()),
      this.activity.subscribe(() => { this.changed.fire(); void this.panel?.webview.postMessage({ type: 'sessions', rows: this.activity.list() }); }),
    );
  }
  getTreeItem(item: vscode.TreeItem): vscode.TreeItem { return item; }
  getChildren(): vscode.TreeItem[] {
    const rows = this.activity.list();
    const active = rows.filter(r => ['preparing', 'sending', 'running', 'verifying'].includes(r.status)).length;
    const item = new vscode.TreeItem(`Ver sesiones · ${active} activas`, vscode.TreeItemCollapsibleState.None);
    item.iconPath = new vscode.ThemeIcon(active ? 'sync~spin' : 'pulse');
    item.command = { command: 'sdd.sessions.open', title: 'Ver sesiones de agentes' };
    item.description = rows[0]?.message.slice(0, 100);
    return [item];
  }
  open(): void {
    if (this.panel) { this.panel.reveal(vscode.ViewColumn.One); return; }
    const panel = vscode.window.createWebviewPanel('sddSessions', 'Sesiones de agentes SDD', vscode.ViewColumn.One,
      { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [], enableCommandUris: false });
    this.panel = panel;
    const receive = panel.webview.onDidReceiveMessage(message => {
      if (message?.type === 'ready') void panel.webview.postMessage({ type: 'sessions', rows: this.activity.list() });
    });
    panel.onDidDispose(() => { receive.dispose(); if (this.panel === panel) this.panel = undefined; });
    panel.webview.html = agentSessionsHtml();
  }
}

export function agentSessionsHtml(): string {
  const nonce = randomBytes(16).toString('hex');
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'"><meta name="viewport" content="width=device-width,initial-scale=1"><style nonce="${nonce}">
body{font-family:var(--vscode-font-family);color:var(--vscode-foreground);background:var(--vscode-editor-background);padding:24px;max-width:1100px;margin:auto}article{border:1px solid var(--vscode-panel-border);border-radius:8px;padding:18px;margin:16px 0}h2{font-size:18px}p,li{white-space:pre-wrap;overflow-wrap:anywhere}small{color:var(--vscode-descriptionForeground)}.active{border-left:4px solid var(--vscode-progressBar-background)}.error{border-left:4px solid var(--vscode-errorForeground)}.pulse{display:block;animation:pulse 1s infinite}@keyframes pulse{50%{opacity:.3}}@media(prefers-reduced-motion:reduce){.pulse{animation:none}}li{margin:8px 0}summary{cursor:pointer}
</style></head><body><h1>Sesiones de agentes SDD</h1><p id="summary" role="status" aria-live="polite">Esperando estado del host…</p><small>Actividad observada del SDK durante esta ventana de VS Code. Los subagentes aparecen cuando empieza su ejecución real.</small><main id="sessions"></main><script nonce="${nonce}">
const vscode=acquireVsCodeApi();const labels={preparing:'Preparando',sending:'Enviando encargo',running:'En ejecución',verifying:'Verificando',completed:'Completado',blocked:'Bloqueado',error:'Error',interrupted:'Interrumpido'};
function node(tag,text){const element=document.createElement(tag);element.textContent=text;return element}
window.addEventListener('message',({data})=>{if(data?.type!=='sessions'||!Array.isArray(data.rows))return;const root=document.getElementById('sessions');const open=new Set([...root.querySelectorAll('details[open]')].map(d=>d.dataset.id));root.replaceChildren();const active=data.rows.filter(r=>['preparing','sending','running','verifying'].includes(r.status));document.getElementById('summary').textContent=active.length+' sesiones activas · '+data.rows.length+' encargos';if(!data.rows.length)root.append(node('p','Todavía no hay encargos en esta ventana. Al validar requisitos aparecerá aquí la generación de specs.'));for(const row of data.rows){const article=node('article','');article.className=active.includes(row)?'active':['blocked','error','interrupted'].includes(row.status)?'error':'';article.append(node('h2',row.title));const status=node('p',(active.includes(row)?'● ':'')+(labels[row.status]||row.status));if(active.includes(row))status.className='pulse';article.append(status,node('small','Sesión: '+(row.sessionId||'pendiente de conexión')+' · '+new Date(row.updatedAt).toLocaleTimeString()),node('p',row.message));if(row.agents.length){const list=node('ul','');for(const agent of row.agents)list.append(node('li',agent.name+' · '+({running:'Trabajando',completed:'Terminado',error:'Error'}[agent.status]||agent.status)));article.append(list)}else article.append(node('small','Sin subagentes iniciados todavía.'));const details=node('details','');details.dataset.id=row.id;details.open=open.has(row.id);details.append(node('summary','Eventos del encargo'));const events=node('ol','');for(const event of row.events)events.append(node('li',new Date(event.at).toLocaleTimeString()+' · '+event.message));details.append(events);article.append(details);root.append(article)}});vscode.postMessage({type:'ready'});
</script></body></html>`;
}
