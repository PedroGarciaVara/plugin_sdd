import * as vscode from 'vscode';

export const EMPRESARIAL_USERNAME_KEY = 'usuario_empresarial';
export const EMPRESARIAL_PASSWORD_KEY = 'contraseña_empresarial';

export interface EnterpriseCredentials {
  readonly username: string;
  readonly password: string;
}

export class SecretManager {
  public constructor(private readonly storage: vscode.SecretStorage) {}

  public async configure(): Promise<void> {
    const username = await vscode.window.showInputBox({
      title: 'Configurar usuario empresarial',
      prompt: 'Introduce el usuario empresarial',
      value: await this.storage.get(EMPRESARIAL_USERNAME_KEY),
      ignoreFocusOut: true,
      validateInput: (value) => value.trim() ? undefined : 'El usuario es obligatorio.',
    });

    if (username === undefined) {
      return;
    }

    const password = await vscode.window.showInputBox({
      title: 'Configurar contraseña empresarial',
      prompt: 'Introduce la contraseña empresarial',
      password: true,
      ignoreFocusOut: true,
      validateInput: (value) => value ? undefined : 'La contraseña es obligatoria.',
    });

    if (password === undefined) {
      return;
    }

    await this.setCredentials(username.trim(), password);
    void vscode.window.showInformationMessage('Credenciales empresariales guardadas de forma segura.');
  }

  public async setCredentials(username: string, password: string): Promise<void> {
    await this.storage.store(EMPRESARIAL_USERNAME_KEY, username);
    await this.storage.store(EMPRESARIAL_PASSWORD_KEY, password);
  }

  public async getCredentials(): Promise<EnterpriseCredentials | undefined> {
    const [username, password] = await Promise.all([
      this.storage.get(EMPRESARIAL_USERNAME_KEY),
      this.storage.get(EMPRESARIAL_PASSWORD_KEY),
    ]);

    if (!username || !password) {
      return undefined;
    }

    return { username, password };
  }

  public async clear(): Promise<void> {
    await Promise.all([
      this.storage.delete(EMPRESARIAL_USERNAME_KEY),
      this.storage.delete(EMPRESARIAL_PASSWORD_KEY),
    ]);
    void vscode.window.showInformationMessage('Credenciales empresariales eliminadas.');
  }

  public async hasCredentials(): Promise<boolean> {
    return (await this.getCredentials()) !== undefined;
  }
}