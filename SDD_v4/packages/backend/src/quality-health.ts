import { access } from "node:fs/promises";
import { constants } from "node:fs";
import { resolve } from "node:path";
import type { FactoryConfiguration } from "../../../project_configuration/runtime/index.js";
import { sandboxHealth } from "../../../agent_session/sandbox.js";

export type QualitySignal = {
  id: string;
  area: "runtime" | "quality" | "integration";
  status: "pass" | "available" | "blocked" | "not_configured";
  command?: string;
  required: boolean;
  detail: string;
};

type McpHealthPort = {
  mode: "mcp-sdd" | "test";
  hostApprovalReady: boolean;
  health(): Promise<{ healthy: boolean; detail: string }>;
};

async function executable(name: string): Promise<boolean> {
  return import("node:child_process").then(({ execFile }) =>
    new Promise<boolean>((resolve) => {
      execFile("sh", ["-c", `command -v ${name}`], (error) => resolve(!error));
    }),
  );
}

async function rootFile(path: string): Promise<boolean> {
  try {
    await access(path, constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

async function postgresServerAvailable(): Promise<boolean> {
  try {
    const { execFile } = await import("node:child_process");
    const bindir = await new Promise<string>((resolve, reject) => {
      execFile("pg_config", ["--bindir"], (error, stdout) =>
        error ? reject(error) : resolve(stdout.trim()),
      );
    });
    await access(`${bindir}/initdb`, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export async function qualityHealthMatrix(
  configuration: FactoryConfiguration,
  mcp: McpHealthPort,
  cwd = resolve(import.meta.dirname, "../../.."),
): Promise<{ status: "healthy" | "degraded"; signals: QualitySignal[] }> {
  const [sandbox, mcpHealth, postgresClient, postgresServer, chromium, chromiumBrowser, googleChrome, packageJson, playwrightConfig] =
    await Promise.all([
      sandboxHealth(configuration.runtime),
      mcp.health(),
      executable("psql"),
      postgresServerAvailable(),
      executable("chromium"),
      executable("chromium-browser"),
      executable("google-chrome"),
      rootFile(`${cwd}/package.json`),
      rootFile(`${cwd}/playwright.config.ts`),
    ]);
  const browser = chromium || chromiumBrowser || googleChrome;
  const requiredRuntime = process.version === "v22.24.0" || /^v22\./.test(process.version);
  const registryConfigured = Boolean(configuration.environment.SDD_SKILL_DATABASE_URL);
  const signals: QualitySignal[] = [
    {
      id: "runtime.node22",
      area: "runtime",
      required: true,
      status: requiredRuntime ? "pass" : "blocked",
      detail: `Node ${process.version}.`,
    },
    {
      id: "quality.preflight",
      area: "quality",
      required: true,
      status: packageJson ? "available" : "blocked",
      command: "npm run preflight",
      detail: packageJson ? "Comando declarado en el workspace." : "No existe package.json.",
    },
    {
      id: "quality.typecheck",
      area: "quality",
      required: true,
      status: packageJson ? "available" : "blocked",
      command: "npm run typecheck",
      detail: packageJson ? "Cubierto por workspaces domain/backend/frontend." : "Workspace incompleto.",
    },
    {
      id: "quality.tests",
      area: "quality",
      required: true,
      status: packageJson ? "available" : "blocked",
      command: "npm test",
      detail: "Suite determinista local de backend y dominio.",
    },
    {
      id: "quality.build",
      area: "quality",
      required: true,
      status: packageJson ? "available" : "blocked",
      command: "npm run build",
      detail: "Build de todos los workspaces.",
    },
    {
      id: "integration.e2e",
      area: "integration",
      required: false,
      status: browser && playwrightConfig ? "available" : "blocked",
      command: "npm run test:e2e",
      detail: browser
        ? "Chromium detectable; la suite requiere los puertos locales."
        : "No hay navegador Chromium en PATH o instalación Playwright.",
    },
    {
      id: "integration.registry",
      area: "integration",
      required: false,
      status: registryConfigured || postgresServer ? "available" : "blocked",
      command: "npm run test:registry",
      detail: registryConfigured
        ? "SDD_SKILL_DATABASE_URL configurada."
        : postgresServer
          ? "Prueba efímera disponible mediante pg_config --bindir."
          : "No hay base configurada ni servidor PostgreSQL local.",
    },
    {
      id: "integration.postgres",
      area: "integration",
      required: false,
      status: postgresClient && postgresServer ? "available" : "blocked",
      command: "npm run test:registry",
      detail: postgresClient && postgresServer
        ? "Cliente y servidor PostgreSQL disponibles (incluido initdb vía pg_config)."
        : `Faltan prerrequisitos: ${[!postgresClient && "psql", !postgresServer && "initdb"].filter(Boolean).join(", ") || "servidor"}.`,
    },
    {
      id: "integration.mcp",
      area: "integration",
      required: true,
      status: mcpHealth.healthy ? "pass" : "blocked",
      detail: `${mcp.mode}: ${mcpHealth.detail}`,
    },
    {
      id: "runtime.agent-sandbox",
      area: "runtime",
      required: true,
      status: sandbox.available ? "pass" : "blocked",
      detail: sandbox.detail,
    },
  ];
  const degraded = signals.some(signal => signal.required && signal.status === "blocked");
  return { status: degraded ? "degraded" : "healthy", signals };
}
