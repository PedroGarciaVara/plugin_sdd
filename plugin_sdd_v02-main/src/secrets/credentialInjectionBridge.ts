import { randomBytes } from 'node:crypto';
import * as http from 'node:http';
import type { EnterpriseCredentials } from './secretManager';

const DEFAULT_TTL_MS = 60_000;
const TOKEN_HEADER = 'x-sdd-credential-token';

export interface CredentialInjectionHandle {
  readonly endpoint: string;
  readonly token: string;
  readonly expiresAt: number;
}

export interface CredentialSource {
  hasCredentials(): Promise<boolean>;
  getCredentials(): Promise<EnterpriseCredentials | undefined>;
}

interface PendingInjection {
  readonly token: string;
  readonly expiresAt: number;
  readonly timer: NodeJS.Timeout;
}

export class CredentialInjectionBridge {
  private server: http.Server | undefined;
  private pending: PendingInjection | undefined;

  public constructor(
    private readonly credentialSource: CredentialSource,
    private readonly ttlMs = DEFAULT_TTL_MS,
  ) {}

  public async prepare(): Promise<CredentialInjectionHandle> {
    if (!(await this.credentialSource.hasCredentials())) {
      throw new Error('No hay credenciales empresariales configuradas.');
    }

    this.dispose();

    const token = randomBytes(32).toString('hex');
    const expiresAt = Date.now() + this.ttlMs;
    const timer = setTimeout(() => this.dispose(), this.ttlMs);
    timer.unref();

    const server = http.createServer((request, response) => {
      this.handleRequest(request, response);
    });
    this.server = server;
    this.pending = { token, expiresAt, timer };

    try {
      await this.listen(server);
    } catch (error) {
      this.dispose();
      throw error;
    }

    const address = server.address();
    if (!address || typeof address === 'string') {
      this.dispose();
      throw new Error('No se pudo obtener el puerto del puente de credenciales.');
    }

    return {
      endpoint: `http://127.0.0.1:${address.port}/v1/credentials`,
      token,
      expiresAt,
    };
  }

  public dispose(): void {
    if (this.pending) {
      clearTimeout(this.pending.timer);
      this.pending = undefined;
    }

    const server = this.server;
    this.server = undefined;
    if (server?.listening) {
      server.close();
    }
  }

  public isAwaitingConsumption(): boolean {
    return this.pending !== undefined;
  }

  private listen(server: http.Server): Promise<void> {
    return new Promise((resolve, reject) => {
      const onError = (error: Error): void => {
        server.off('listening', onListening);
        reject(error);
      };
      const onListening = (): void => {
        server.off('error', onError);
        resolve();
      };

      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(0, '127.0.0.1');
    });
  }

  private handleRequest(request: http.IncomingMessage, response: http.ServerResponse): void {
    const requestUrl = new URL(request.url ?? '/', 'http://127.0.0.1');
    const headers = {
      'Access-Control-Allow-Headers': TOKEN_HEADER,
      'Access-Control-Allow-Methods': 'OPTIONS, POST',
      'Access-Control-Allow-Origin': request.headers.origin ?? '*',
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
      Vary: 'Origin',
    };

    if (!this.isLoopback(request.socket.remoteAddress)) {
      this.writeResponse(response, 403, headers, { error: 'Solo se permiten solicitudes locales.' });
      return;
    }

    if (request.method === 'OPTIONS' && requestUrl.pathname === '/v1/credentials') {
      this.writeResponse(response, 204, headers);
      return;
    }

    if (request.method !== 'POST' || requestUrl.pathname !== '/v1/credentials') {
      this.writeResponse(response, 405, headers, { error: 'Método o ruta no permitidos.' });
      return;
    }

    const suppliedToken = request.headers[TOKEN_HEADER];
    const pending = this.pending;
    if (
      typeof suppliedToken !== 'string' ||
      !pending ||
      pending.expiresAt <= Date.now() ||
      suppliedToken !== pending.token
    ) {
      this.writeResponse(response, 401, headers, { error: 'Token inválido o expirado.' });
      return;
    }

    this.pending = undefined;
    clearTimeout(pending.timer);
    const server = this.server;
    this.server = undefined;
    void this.sendCredentials(response, headers, server);
  }

  private async sendCredentials(
    response: http.ServerResponse,
    headers: Record<string, string>,
    server: http.Server | undefined,
  ): Promise<void> {
    try {
      const credentials = await this.credentialSource.getCredentials();
      if (!credentials) {
        this.writeResponse(response, 409, headers, { error: 'Las credenciales ya no están disponibles.' });
        return;
      }

      this.writeResponse(response, 200, headers, credentials);
    } catch {
      this.writeResponse(response, 500, headers, { error: 'No se pudieron obtener las credenciales.' });
    } finally {
      if (server?.listening) {
        server.close();
      }
    }
  }

  private writeResponse(
    response: http.ServerResponse,
    statusCode: number,
    headers: Record<string, string>,
    body?: EnterpriseCredentials | { error: string },
  ): void {
    response.writeHead(statusCode, headers);
    response.end(body ? JSON.stringify(body) : undefined);
  }

  private isLoopback(address: string | undefined): boolean {
    return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
  }
}