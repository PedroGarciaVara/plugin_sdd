import * as vscode from 'vscode';
import { SecretManager } from '../secrets/secretManager';

const CREDENTIALS_VIEW_ID = 'sdd.credentials';

type CredentialTreeItemKind = 'status' | 'configure' | 'clear' | 'prepare';

interface CredentialTreeItem {
  readonly kind: CredentialTreeItemKind;
  readonly configured: boolean;
}

export class EnterpriseCredentialsView implements vscode.TreeDataProvider<CredentialTreeItem> {
  private readonly changed = new vscode.EventEmitter<CredentialTreeItem | undefined>();
  public readonly onDidChangeTreeData = this.changed.event;

  public constructor(
    private readonly secretManager: SecretManager,
  ) {}

  public register(context: vscode.ExtensionContext): void {
    context.subscriptions.push(
      vscode.window.registerTreeDataProvider(CREDENTIALS_VIEW_ID, this),
      vscode.commands.registerCommand('sdd.credentials.refresh', () => this.refresh()),
      vscode.commands.registerCommand('sdd.configureEnterpriseCredentials', async () => {
        await this.secretManager.configure();
        this.refresh();
      }),
      vscode.commands.registerCommand('sdd.clearEnterpriseCredentials', async () => {
        const confirmation = await vscode.window.showWarningMessage(
          '¿Eliminar las credenciales empresariales guardadas?',
          { modal: true },
          'Eliminar',
        );
        if (confirmation !== 'Eliminar') {
          return;
        }
        await this.secretManager.clear();
        this.refresh();
      }),
      vscode.commands.registerCommand('sdd.prepareEnterpriseCredentialInjection', () => this.prepareInjection()),
      vscode.commands.registerCommand('sdd.showEnterpriseCredentialStatus', () => this.showStatus()),
      this.changed,
    );
  }

  public getTreeItem(node: CredentialTreeItem): vscode.TreeItem {
    switch (node.kind) {
      case 'status': {
        const item = new vscode.TreeItem('Estado', vscode.TreeItemCollapsibleState.None);
        item.description = node.configured ? 'Configuradas' : 'No configuradas';
        item.iconPath = new vscode.ThemeIcon(node.configured ? 'pass-filled' : 'warning');
        item.tooltip = node.configured
          ? 'Las credenciales empresariales están almacenadas de forma segura.'
          : 'Configura las credenciales empresariales para habilitar la inyección.';
        item.command = {
          command: 'sdd.showEnterpriseCredentialStatus',
          title: 'Ver estado de credenciales empresariales',
        };
        return item;
      }
      case 'configure':
        return this.actionItem(
          node.configured ? 'Actualizar credenciales' : 'Configurar credenciales',
          'key',
          'sdd.configureEnterpriseCredentials',
        );
      case 'clear':
        return this.actionItem('Eliminar credenciales', 'trash', 'sdd.clearEnterpriseCredentials');
      case 'prepare':
        return this.actionItem('Preparar inyección', 'debug-disconnect', 'sdd.prepareEnterpriseCredentialInjection');
    }
  }

  public async getChildren(node?: CredentialTreeItem): Promise<CredentialTreeItem[]> {
    if (node) {
      return [];
    }

    const configured = await this.secretManager.hasCredentials();
    const items: CredentialTreeItem[] = [
      { kind: 'status', configured },
      { kind: 'configure', configured },
    ];

    if (configured) {
      items.push(
        { kind: 'prepare', configured },
        { kind: 'clear', configured },
      );
    }

    return items;
  }

  private actionItem(label: string, icon: string, command: string): vscode.TreeItem {
    const item = new vscode.TreeItem(label, vscode.TreeItemCollapsibleState.None);
    item.iconPath = new vscode.ThemeIcon(icon);
    item.command = { command, title: label };
    return item;
  }

  private refresh(): void {
    this.changed.fire(undefined);
  }

  private async prepareInjection(): Promise<void> {
    void vscode.window.showInformationMessage(
      'Usa #prepareCredentialInjection con el pageId de la página compartida; la extensión usará read_page, type_in_page y screenshot_page sin JavaScript ni submit.',
    );
  }

  private async showStatus(): Promise<void> {
    const configured = await this.secretManager.hasCredentials();
    void vscode.window.showInformationMessage(
      configured
        ? 'Las credenciales empresariales están configuradas.'
        : 'Las credenciales empresariales no están configuradas.',
    );
  }
}