import * as vscode from 'vscode';

const VIEW_ID = 'sdd.agentLog';

class AgentLogLauncherItem extends vscode.TreeItem {
  public constructor() {
    super('Ver registros SQLite', vscode.TreeItemCollapsibleState.None);
    this.iconPath = new vscode.ThemeIcon('database');
    this.command = {
      command: 'sdd.agents.viewLog',
      title: 'Ver registros SQLite',
    };
  }
}

export class AgentLogLauncherView implements vscode.TreeDataProvider<AgentLogLauncherItem> {
  public register(context: vscode.ExtensionContext): void {
    context.subscriptions.push(
      vscode.window.registerTreeDataProvider(VIEW_ID, this),
    );
  }

  public getTreeItem(item: AgentLogLauncherItem): vscode.TreeItem { return item; }

  public getChildren(element?: AgentLogLauncherItem): AgentLogLauncherItem[] {
    return element ? [] : [new AgentLogLauncherItem()];
  }
}