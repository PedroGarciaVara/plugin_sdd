import * as http from 'node:http';
import { existsSync } from 'node:fs';
import {
  chromium,
  expect,
  request as playwrightRequest,
  test,
  type APIRequestContext,
  type Browser,
} from '@playwright/test';
import {
  CredentialInjectionBridge,
  type CredentialInjectionHandle,
  type CredentialSource,
} from '../../src/secrets/credentialInjectionBridge';
import {
  buildCredentialInjectionInstructions,
  findTextboxReference,
} from '../../src/tools/credentialInjectionContract';

const TEST_CREDENTIALS = {
  username: 'test.enterprise.user',
  password: 'test-only-password-42',
};

test('locates current accessible textbox refs without using DOM selectors', () => {
  const snapshot = [
    '- textbox "Username" [ref=e66]',
    '- textbox "Password" [ref=e67]',
  ].join('\n');

  expect(findTextboxReference(snapshot, 'Username')).toEqual({
    ref: 'e66',
    line: '- textbox "Username" [ref=e66]',
  });
  expect(findTextboxReference(snapshot, 'Password')?.ref).toBe('e67');
});

function findLocalChromium(): string | undefined {
  const configuredPath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  const candidates = [
    configuredPath,
    process.env.PROGRAMFILES && `${process.env.PROGRAMFILES}\\Google\\Chrome\\Application\\chrome.exe`,
    process.env['PROGRAMFILES(X86)'] && `${process.env['PROGRAMFILES(X86)']}\\Google\\Chrome\\Application\\chrome.exe`,
    process.env.LOCALAPPDATA && `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
    process.env.PROGRAMFILES && `${process.env.PROGRAMFILES}\\Microsoft\\Edge\\Application\\msedge.exe`,
  ];

  return candidates.find((candidate): candidate is string => Boolean(candidate && existsSync(candidate)));
}

async function startFormServer(): Promise<{ readonly url: string; close(): Promise<void> }> {
  const server = http.createServer((_request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end(`<!doctype html>
      <html lang="en">
        <body>
          <form>
            <label for="username">Username</label>
            <input id="username" name="username" />
            <label for="password">Password</label>
            <input id="password" name="password" type="password" />
          </form>
        </body>
      </html>`);
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  const address = server.address();
  if (!address || typeof address === 'string') {
    server.close();
    throw new Error('No se pudo obtener el puerto del formulario de prueba.');
  }

  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    }),
  };
}

async function injectCredentials(
  page: Page,
  api: APIRequestContext,
  handle: CredentialInjectionHandle,
): Promise<{
  readonly pageId: string;
  readonly url: string;
  readonly usernameFilled: true;
  readonly passwordFilled: true;
  readonly submitted: false;
}> {
  const bridgeResponse = await api.post(handle.endpoint, {
    headers: { 'x-sdd-credential-token': handle.token },
  });
  expect(bridgeResponse.status()).toBe(200);

  const credentials = await bridgeResponse.json() as { username: string; password: string };
  await page.getByLabel('Username').fill(credentials.username);
  await page.getByLabel('Password').fill(credentials.password);

  return {
    pageId: 'shared-page-123',
    url: page.url(),
    usernameFilled: true,
    passwordFilled: true,
    submitted: false,
  };
}

test('test_01 injects stored credentials once without exposing them in the result', async () => {
  const credentialSource: CredentialSource = {
    hasCredentials: async () => true,
    getCredentials: async () => TEST_CREDENTIALS,
  };
  const bridge = new CredentialInjectionBridge(credentialSource, 10_000);
  const formServer = await startFormServer();
  let browser: Browser | undefined;
  let api: APIRequestContext | undefined;

  try {
    const executablePath = findLocalChromium();
    browser = await chromium.launch(executablePath ? { executablePath } : undefined);
    api = await playwrightRequest.newContext();
    const handle = await bridge.prepare();
    const page = await browser.newPage();
    await page.goto(formServer.url);

    const result = await injectCredentials(page, api, handle);

    await expect(page.getByLabel('Username')).toHaveValue(TEST_CREDENTIALS.username);
    await expect(page.getByLabel('Password')).toHaveValue(TEST_CREDENTIALS.password);
    expect(result).toEqual({
      pageId: 'shared-page-123',
      url: `${formServer.url}/`,
      usernameFilled: true,
      passwordFilled: true,
      submitted: false,
    });
    expect(JSON.stringify(result)).not.toContain(TEST_CREDENTIALS.username);
    expect(JSON.stringify(result)).not.toContain(TEST_CREDENTIALS.password);

    try {
      const replayResponse = await api.post(handle.endpoint, {
        headers: { 'x-sdd-credential-token': handle.token },
      });
      expect(replayResponse.status()).toBe(401);
    } catch (error) {
      expect(String(error)).toMatch(/ECONNREFUSED|socket hang up|connect/i);
    }
  } finally {
    await api?.dispose();
    await browser?.close();
    bridge.dispose();
    await formServer.close();
  }
});

test('test_01 supports browser-context preflight before the one-shot POST', async () => {
  const credentialSource: CredentialSource = {
    hasCredentials: async () => true,
    getCredentials: async () => TEST_CREDENTIALS,
  };
  const bridge = new CredentialInjectionBridge(credentialSource, 10_000);

  try {
    const handle = await bridge.prepare();
    const preflight = await new Promise<{ statusCode?: number; headers: http.IncomingHttpHeaders }>((resolve, reject) => {
      const request = http.request(handle.endpoint, {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://example.test',
          'Access-Control-Request-Headers': 'x-sdd-credential-token',
          'Access-Control-Request-Method': 'POST',
        },
      }, (response) => {
        response.resume();
        response.once('end', () => resolve({ statusCode: response.statusCode, headers: response.headers }));
      });
      request.once('error', reject);
      request.end();
    });

    expect(preflight.statusCode).toBe(204);
    expect(preflight.headers['access-control-allow-origin']).toBe('https://example.test');
    expect(preflight.headers['access-control-allow-headers']).toContain('x-sdd-credential-token');
    expect(bridge.isAwaitingConsumption()).toBe(true);
  } finally {
    bridge.dispose();
  }
});

test('visible MCP instructions require a fresh snapshot and visual confirmation', () => {
  const instructions = buildCredentialInjectionInstructions('shared-page-123');

  expect(instructions).toContain('read_page');
  expect(instructions).toContain('type_in_page');
  expect(instructions).toContain('screenshot_page');
  expect(instructions).toContain('shared-page-123');
  expect(instructions).toContain('Solo considera éxito si los valores aparecen también en la captura.');
  expect(instructions).not.toContain(TEST_CREDENTIALS.username);
  expect(instructions).not.toContain(TEST_CREDENTIALS.password);
});