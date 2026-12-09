import * as vscode from 'vscode';
import { AgentLogStore } from '../storage/agentLogStore';

const COMMAND_ID = 'sdd.agents.viewLog';

export class AgentLogView {
  private panel: vscode.WebviewPanel | undefined;

  public constructor(private readonly store: AgentLogStore) {}

  public register(context: vscode.ExtensionContext): void {
    context.subscriptions.push(
      vscode.commands.registerCommand(COMMAND_ID, () => this.open()),
    );
  }

  private open(): void {
    if (this.panel) {
      this.panel.reveal(vscode.ViewColumn.One);
      void this.refresh();
      return;
    }

    this.panel = vscode.window.createWebviewPanel(
      'sddAgentLog',
      'Registros SQLite',
      vscode.ViewColumn.One,
      { enableScripts: true, retainContextWhenHidden: true },
    );
    this.panel.webview.html = agentLogHtml();
    const messageSubscription = this.panel.webview.onDidReceiveMessage(
      (message: { type?: string }) => {
        if (message.type === 'refresh') {
          void this.refresh();
        }
      },
      undefined,
      [],
    );
    this.panel.onDidDispose(() => {
      messageSubscription.dispose();
      this.panel = undefined;
    }, undefined, []);
    void this.refresh();
  }

  private async refresh(): Promise<void> {
    const panel = this.panel;
    if (!panel) return;

    try {
      const records = await this.store.get_all_agent_records();
      await panel.webview.postMessage({ type: 'records', records });
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : 'Error desconocido al leer SQLite.';
      await panel.webview.postMessage({
        type: 'error',
        message: `No se pudieron leer los registros SQLite: ${detail}. Pulsa «Reintentar».`,
      });
    }
  }
}

function agentLogHtml(): string {
  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    body { color: var(--vscode-foreground); background: var(--vscode-editor-background); font-family: var(--vscode-font-family); padding: 12px; }
    button { color: var(--vscode-button-foreground); background: var(--vscode-button-background); border: 0; padding: 6px 12px; cursor: pointer; }
    button:hover { background: var(--vscode-button-hoverBackground); }
    #message { margin: 12px 0; }
    .error { color: var(--vscode-errorForeground); }
    table { border-collapse: collapse; width: 100%; margin-top: 12px; }
    th, td { border: 1px solid var(--vscode-panel-border); padding: 6px 8px; text-align: left; }
    th { background: var(--vscode-editor-inactiveSelectionBackground); }
  </style>
</head>
<body>
  <h2>Registros SQLite</h2>
  <button id="refresh" type="button">Refrescar</button>
  <div id="message" role="status">Cargando registros…</div>
  <table id="records" hidden>
    <thead><tr><th>id</th><th>agent_name</th><th>title</th><th>status</th><th>created_at</th></tr></thead>
    <tbody></tbody>
  </table>
  <script>
    const vscode = acquireVsCodeApi();
    const message = document.getElementById('message');
    const table = document.getElementById('records');
    const tbody = table.querySelector('tbody');
    document.getElementById('refresh').addEventListener('click', () => {
      message.className = '';
      message.textContent = 'Actualizando…';
      table.hidden = true;
      vscode.postMessage({ type: 'refresh' });
    });
    const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[character]));
    window.addEventListener('message', ({ data }) => {
      if (data.type === 'error') {
        message.className = 'error';
        message.textContent = data.message;
        table.hidden = true;
        return;
      }
      if (data.type !== 'records') return;
      tbody.innerHTML = '';
      if (!data.records.length) {
        message.className = '';
        message.textContent = 'La tabla agent_log está vacía.';
        table.hidden = true;
        return;
      }
      for (const record of data.records) {
        const row = document.createElement('tr');
        row.innerHTML = [record.id, record.agent_name, record.title, record.status, record.created_at]
          .map(escapeHtml).map((value) => '<td>' + value + '</td>').join('');
        tbody.appendChild(row);
      }
      message.className = '';
      message.textContent = data.records.length + ' registro(s).';
      table.hidden = false;
    });
  </script>
</body>
</html>`;
}
