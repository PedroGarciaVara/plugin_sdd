import { spawn } from "node:child_process";
import { delimiter, resolve } from "node:path";
import { SerialOperationQueue } from "./serial-operation-queue.js";

export type McpSddHostBridgeConfiguration = Readonly<{
  repositoryPath?: string;
  pythonPath?: string;
  databaseUrl?: string;
  hostDatabaseUrl?: string;
  embeddingProvider?: string;
  processEnvironment: Readonly<{
    home?: string;
    language?: string;
    path?: string;
    pythonPath?: string;
    display?: string;
    waylandDisplay?: string;
    xauthority?: string;
    runtimeDirectory?: string;
  }>;
}>;

type HostAction = "check_closure" | "execute_tasks" | "accept_execution";

/** Runs only trusted host decisions; artifact/catalog operations belong to the TS PostgreSQL domain. */
export class McpSddHostBridge {
  private databaseUrl: string;
  private readonly operations = new SerialOperationQueue();
  readonly repositoryPath: string;
  readonly python: string;

  constructor(private readonly configuration: McpSddHostBridgeConfiguration) {
    this.repositoryPath = resolve(configuration.repositoryPath ?? defaultHostRuntimePath());
    this.python = configuration.pythonPath ?? resolve(this.repositoryPath, ".venv/bin/python");
    this.databaseUrl = configuration.hostDatabaseUrl ?? "";
  }

  get hostDatabaseUrl(): string { return this.databaseUrl; }

  configureHostDatabase(url: string): void {
    if (!/^postgresql\+psycopg:\/\//i.test(url)) throw new Error("La URL del host debe usar postgresql+psycopg://.");
    if (/[<{].*(?:CONTRASEÑA|PASSWORD).*?[}>]/i.test(url) || /(?:CONTRASEÑA|PASSWORD)|NUEVA_CONTRASE%C3%91A/i.test(url)) {
      throw new Error("Sustituye <NUEVA_CONTRASEÑA> por la contraseña real; el placeholder no es un valor válido.");
    }
    this.databaseUrl = url;
  }

  clearHostDatabase(): void { this.databaseUrl = ""; }

  hostDecision(action: HostAction, payload: Record<string, unknown>): Promise<unknown> {
    return this.operations.run(() => this.runHostDecision(action, payload));
  }

  async close(): Promise<void> {}

  private async runHostDecision(action: HostAction, payload: Record<string, unknown>): Promise<unknown> {
    if (["execute_tasks", "accept_execution"].includes(action) && !this.databaseUrl) {
      throw new Error("La decisión host requiere configurar el rol host dedicado de MCP-SDD.");
    }
    const script = resolve(import.meta.dirname, "../host/v4-host-decision.py");
    const result = await new Promise<string>((resolveResult, reject) => {
      const processEnvironment = this.configuration.processEnvironment;
      const environment: Record<string, string> = {
        ...(processEnvironment.home === undefined ? {} : { HOME: processEnvironment.home }),
        ...(processEnvironment.language === undefined ? {} : { LANG: processEnvironment.language }),
        ...(processEnvironment.path === undefined ? {} : { PATH: processEnvironment.path }),
        ...(processEnvironment.display === undefined ? {} : { DISPLAY: processEnvironment.display }),
        ...(processEnvironment.waylandDisplay === undefined ? {} : { WAYLAND_DISPLAY: processEnvironment.waylandDisplay }),
        ...(processEnvironment.xauthority === undefined ? {} : { XAUTHORITY: processEnvironment.xauthority }),
        ...(processEnvironment.runtimeDirectory === undefined ? {} : { XDG_RUNTIME_DIR: processEnvironment.runtimeDirectory }),
        PYTHONPATH: [this.repositoryPath, resolve(import.meta.dirname, "../../agent_session/adapters/refinement"), processEnvironment.pythonPath].filter(Boolean).join(delimiter),
        EMBEDDING_PROVIDER: this.configuration.embeddingProvider ?? "local",
      };
      if (this.configuration.databaseUrl) environment.DATABASE_URL = this.configuration.databaseUrl;
      if (this.databaseUrl) environment.MCP_SDD_HOST_DATABASE_URL = this.databaseUrl;
      const child = spawn(this.python, ["-B", script], {
        cwd: this.repositoryPath, env: environment, stdio: ["pipe", "pipe", "pipe"],
      });
      let stdout = "";
      let diagnostics = "";
      const timer = setTimeout(() => child.kill(), action === "execute_tasks" ? 1_800_000 : 20_000);
      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => { stdout += chunk; });
      child.stderr.on("data", (chunk: string) => { diagnostics += chunk; });
      child.on("error", reject);
      child.on("close", (code) => {
        clearTimeout(timer);
        if (code !== 0) {
          try {
            const response = JSON.parse(stdout) as { error?: string; error_type?: string; sqlstate?: string };
            reject(new Error([response.error ?? `MCP-SDD host decision failed (${code})`, response.error_type, response.sqlstate].filter(Boolean).join(" · ")));
          } catch {
            reject(new Error(`MCP-SDD host decision failed (${code}): ${diagnostics.length ? "sanitized bridge error" : "no diagnostic"}`));
          }
          return;
        }
        resolveResult(stdout);
      });
      child.stdin.end(JSON.stringify({ action, host_user_id: "local:sdd-v4", ...payload }));
    });
    const response = JSON.parse(result) as { ok: boolean; data?: unknown; error?: string; error_type?: string; sqlstate?: string };
    if (!response.ok || !response.data) {
      throw new Error([response.error ?? "MCP-SDD host decision rejected", response.error_type, response.sqlstate].filter(Boolean).join(" · "));
    }
    return response.data;
  }
}

function defaultHostRuntimePath(): string {
  return resolve(import.meta.dirname, "../python");
}
