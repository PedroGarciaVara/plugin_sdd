import * as vscode from 'vscode';
import { CredentialInjectionBridge } from '../secrets/credentialInjectionBridge';
import {
  buildCredentialInjectionInstructions,
  injectCredentialsWithVisibleMcp,
  type CredentialInjectionToolInput,
} from './credentialInjectionPayload';

export const PREPARE_CREDENTIAL_INJECTION_TOOL_NAME = 'sdd_prepare_credential_injection';

export class PrepareCredentialInjectionTool implements vscode.LanguageModelTool<CredentialInjectionToolInput> {
  public constructor(private readonly credentialBridge: CredentialInjectionBridge) {}

  public prepareInvocation(): vscode.PreparedToolInvocation {
    return {
      invocationMessage: 'Preparando la inyección para la página Playwright compartida...',
      confirmationMessages: {
        title: 'Autorizar inyección de credenciales',
        message: '¿Autorizas preparar una entrega única de las credenciales empresariales para la página Playwright que el agente ya tiene abierta? El agente no recibirá las credenciales ni se abrirá otro navegador.',
      },
    };
  }

  public async invoke(
    options: vscode.LanguageModelToolInvocationOptions<CredentialInjectionToolInput>,
    token: vscode.CancellationToken,
  ): Promise<vscode.LanguageModelToolResult> {
    if (token.isCancellationRequested) {
      throw new vscode.CancellationError();
    }

    const handle = await this.credentialBridge.prepare();
    try {
      const execution = await injectCredentialsWithVisibleMcp(
        handle,
        options.input,
        token,
        options.toolInvocationToken,
      );

      return new vscode.LanguageModelToolResult([
        new vscode.LanguageModelTextPart(JSON.stringify({
          ...execution.result,
          instructions: buildCredentialInjectionInstructions(options.input.pageId ?? ''),
        })),
        ...execution.screenshot,
      ]);
    } catch (error) {
      this.credentialBridge.dispose();
      throw error;
    }
  }
}