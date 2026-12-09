import * as vscode from 'vscode';
import type { CredentialInjectionHandle } from '../secrets/credentialInjectionBridge';
import {
  buildCredentialInjectionInstructions,
  findTextboxReference,
} from './credentialInjectionContract';
export { buildCredentialInjectionInstructions, findTextboxReference } from './credentialInjectionContract';

const DEFAULT_USERNAME_LABEL = 'Username';
const DEFAULT_PASSWORD_LABEL = 'Password';
const TOOL_SUFFIXES = {
  readPage: 'read_page',
  typeInPage: 'type_in_page',
  screenshotPage: 'screenshot_page',
} as const;

export interface CredentialInjectionToolInput {
  readonly pageId?: string;
  readonly usernameLabel?: string;
  readonly passwordLabel?: string;
}

export interface CredentialInjectionVisualResult {
  readonly status: 'visual_confirmation_required';
  readonly pageId: string;
  readonly url?: string;
  readonly usernameRef: string;
  readonly passwordRef: string;
  readonly usernameSnapshotConfirmed: boolean;
  readonly passwordSnapshotConfirmed: boolean;
  readonly screenshotAttached: true;
  readonly submitted: false;
}

interface CredentialValues {
  username: string;
  password: string;
}

export async function injectCredentialsWithVisibleMcp(
  handle: CredentialInjectionHandle,
  input: CredentialInjectionToolInput,
  token: vscode.CancellationToken,
  toolInvocationToken: vscode.ChatParticipantToolToken | undefined,
): Promise<{ readonly result: CredentialInjectionVisualResult; readonly screenshot: unknown[] }> {
  const pageId = input.pageId?.trim();
  if (!pageId) {
    throw new Error('pageId es obligatorio y debe corresponder a la página Playwright compartida.');
  }

  const usernameLabel = input.usernameLabel?.trim() || DEFAULT_USERNAME_LABEL;
  const passwordLabel = input.passwordLabel?.trim() || DEFAULT_PASSWORD_LABEL;
  const readPageTool = findTool(TOOL_SUFFIXES.readPage);
  const typeInPageTool = findTool(TOOL_SUFFIXES.typeInPage);
  const screenshotPageTool = findTool(TOOL_SUFFIXES.screenshotPage);

  const initialSnapshot = await invokeTool(readPageTool.name, { pageId }, toolInvocationToken, token);
  const initialText = extractText(initialSnapshot);
  const initialUsername = findTextboxReference(initialText, usernameLabel);
  const initialPassword = findTextboxReference(initialText, passwordLabel);
  if (!initialUsername || !initialPassword) {
    throw new Error('No se encontraron ambos textboxes en el snapshot actual de la página compartida.');
  }

  const credentials = await consumeBridge(handle, token);
  try {
    await invokeTool(
      typeInPageTool.name,
      {
        pageId,
        ref: initialUsername.ref,
        element: `${usernameLabel} textbox`,
        text: credentials.username,
        submit: false,
      },
      toolInvocationToken,
      token,
    );

    const passwordSnapshot = await invokeTool(readPageTool.name, { pageId }, toolInvocationToken, token);
    const currentPassword = findTextboxReference(extractText(passwordSnapshot), passwordLabel);
    if (!currentPassword) {
      throw new Error('El textbox de contraseña ya no aparece en el snapshot de la página compartida.');
    }

    await invokeTool(
      typeInPageTool.name,
      {
        pageId,
        ref: currentPassword.ref,
        element: `${passwordLabel} textbox`,
        text: credentials.password,
        submit: false,
      },
      toolInvocationToken,
      token,
    );

    const finalSnapshot = await invokeTool(readPageTool.name, { pageId }, toolInvocationToken, token);
    const finalText = extractText(finalSnapshot);
    const screenshotResult = await invokeTool(
      screenshotPageTool.name,
      { pageId },
      toolInvocationToken,
      token,
    );
    const screenshot = extractImageParts(screenshotResult);
    if (!screenshot.length) {
      throw new Error('La tool screenshot_page no devolvió una captura visual.');
    }

    return {
      result: {
        status: 'visual_confirmation_required',
        pageId,
        url: extractUrl(initialText) ?? extractUrl(finalText),
        usernameRef: initialUsername.ref,
        passwordRef: currentPassword.ref,
        usernameSnapshotConfirmed: snapshotContainsValue(finalText, usernameLabel, credentials.username),
        passwordSnapshotConfirmed: snapshotContainsValue(finalText, passwordLabel, credentials.password),
        screenshotAttached: true,
        submitted: false,
      },
      screenshot,
    };
  } finally {
    wipeCredentialValues(credentials);
  }
}

function findTool(suffix: string): vscode.LanguageModelToolInformation {
  const tool = vscode.lm.tools.find((candidate) => {
    const name = candidate.name.toLowerCase();
    return name === suffix || name.endsWith(`_${suffix}`);
  });
  if (!tool) {
    throw new Error(`No está disponible la tool MCP ${suffix}.`);
  }
  return tool;
}

function invokeTool(
  name: string,
  input: object,
  toolInvocationToken: vscode.ChatParticipantToolToken | undefined,
  token: vscode.CancellationToken,
): Thenable<vscode.LanguageModelToolResult> {
  if (token.isCancellationRequested) {
    throw new vscode.CancellationError();
  }
  return vscode.lm.invokeTool(name, { input, toolInvocationToken }, token);
}

async function consumeBridge(
  handle: CredentialInjectionHandle,
  token: vscode.CancellationToken,
): Promise<CredentialValues> {
  if (token.isCancellationRequested) {
    throw new vscode.CancellationError();
  }

  const response = await fetch(handle.endpoint, {
    method: 'POST',
    headers: { 'x-sdd-credential-token': handle.token },
    signal: cancellationSignal(token),
  });
  if (!response.ok) {
    throw new Error('No se pudieron obtener las credenciales del puente local.');
  }

  const body = await response.json() as Partial<CredentialValues>;
  if (typeof body.username !== 'string' || typeof body.password !== 'string') {
    throw new Error('El puente local no devolvió credenciales válidas.');
  }
  return { username: body.username, password: body.password };
}

function cancellationSignal(token: vscode.CancellationToken): AbortSignal {
  const controller = new AbortController();
  if (token.isCancellationRequested) {
    controller.abort();
    return controller.signal;
  }
  token.onCancellationRequested(() => controller.abort());
  return controller.signal;
}

function extractText(result: vscode.LanguageModelToolResult): string {
  return result.content
    .filter((part): part is vscode.LanguageModelTextPart => part instanceof vscode.LanguageModelTextPart)
    .map((part) => part.value)
    .join('\n');
}

function extractImageParts(result: vscode.LanguageModelToolResult): unknown[] {
  return result.content.filter((part) => {
    if (!(part instanceof vscode.LanguageModelDataPart)) return false;
    return part.mimeType.startsWith('image/');
  });
}

function snapshotContainsValue(snapshot: string, label: string, value: string): boolean {
  const textbox = findTextboxReference(snapshot, label);
  return Boolean(textbox && textbox.line.includes(value));
}

function extractUrl(snapshot: string): string | undefined {
  const match = snapshot.match(/(?:url|address|page url)\s*[:=]\s*(https?:\/\/[^\s)]+)/i);
  return match?.[1];
}

function wipeCredentialValues(credentials: CredentialValues): void {
  credentials.username = '';
  credentials.password = '';
}

