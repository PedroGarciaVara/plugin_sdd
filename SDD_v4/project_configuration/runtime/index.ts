import { homedir } from "node:os";
import { delimiter, resolve, join } from "node:path";
import { accessSync, constants as fsConstants } from "node:fs";
import type { AgentProfile } from "@sdd-v4/domain";

export type AgentModelRoutingConfiguration = Readonly<{
  phaseModels: Readonly<Record<AgentProfile["phase"], string | undefined>>;
  complexModel?: string;
  boundedModel?: string;
}>;

export type AgentRuntimeConfiguration = Readonly<{
  copilotCliPath: string;
  timeoutMs?: number;
  sandboxEnabled: boolean;
  sandboxRoot: string;
  sandboxMaxOutputBytes: number;
  refinementModel: string;
  refinementPython: string;
  refinementEntrypoint: string;
  refinementCliDirectory: string;
  executionDatabaseUrl?: string;
  embeddingProvider: string;
  modelRouting?: AgentModelRoutingConfiguration;
  modelEnvironment: Readonly<Record<string, string>>;
  processEnvironment?: ProcessEnvironmentConfiguration;
}>;

export type ProcessEnvironmentConfiguration = Readonly<{
  home?: string;
  language?: string;
  path?: string;
  pythonPath?: string;
  display?: string;
  waylandDisplay?: string;
  xauthority?: string;
  runtimeDirectory?: string;
}>;

export type McpSddConfiguration = Readonly<{
  repositoryPath: string;
  pythonPath: string;
  databaseUrl?: string;
  hostDatabaseUrl?: string;
  embeddingProvider: string;
  processEnvironment: ProcessEnvironmentConfiguration;
}>;

export type FactoryConfiguration = Readonly<{
  port: number;
  uiPort: number;
  host: string;
  dataRoot: string;
  studioDataRoot: string;
  credentialDirectory: string;
  testMode: boolean;
  agentRuntime: "fixture" | "copilot";
  requireDraftReview?: boolean;
  resumeEventToken?: string;
  runtime: AgentRuntimeConfiguration;
  mcpSdd: McpSddConfiguration;
  environment: Readonly<Record<string, string>>;
}>;

export function childProcessEnvironment(
  configuration: ProcessEnvironmentConfiguration,
  options: { ci?: boolean } = {},
): Record<string, string> {
  return {
    ...(configuration.home === undefined ? {} : { HOME: configuration.home }),
    ...(configuration.language === undefined ? {} : { LANG: configuration.language }),
    ...(configuration.path === undefined ? {} : { PATH: configuration.path }),
    ...(configuration.display === undefined ? {} : { DISPLAY: configuration.display }),
    ...(configuration.waylandDisplay === undefined ? {} : { WAYLAND_DISPLAY: configuration.waylandDisplay }),
    ...(configuration.xauthority === undefined ? {} : { XAUTHORITY: configuration.xauthority }),
    ...(configuration.runtimeDirectory === undefined ? {} : { XDG_RUNTIME_DIR: configuration.runtimeDirectory }),
    ...(options.ci ? { CI: "1" } : {}),
  };
}

export function agentChildProcessEnvironment(
  configuration: AgentRuntimeConfiguration,
): Record<string, string> {
  return childProcessEnvironment(configuration.processEnvironment ?? {}, { ci: true });
}

export function pythonDomainChildProcessEnvironment(
  configuration: McpSddConfiguration,
  authorization?: Readonly<{ hostDatabaseUrl: string }>,
): Record<string, string> {
  const environment = childProcessEnvironment(configuration.processEnvironment);
  environment.PYTHONPATH = [
    configuration.repositoryPath,
    configuration.processEnvironment.pythonPath,
  ].filter(Boolean).join(delimiter);
  environment.EMBEDDING_PROVIDER = configuration.embeddingProvider;
  if (configuration.databaseUrl) {
    environment.DATABASE_URL = configuration.databaseUrl;
  }
  if (authorization) {
    environment.MCP_SDD_HOST_DATABASE_URL = authorization.hostDatabaseUrl;
  }
  return environment;
}

function text(env: NodeJS.ProcessEnv, key: string): string | undefined {
  return env[key]?.trim() || undefined;
}

export function resolveExecutablePath(value: string, searchPath: string): string {
  if (value.includes("/") || value.includes("\\")) return resolve(value);
  for (const directory of searchPath.split(delimiter).filter(Boolean)) {
    const candidate = resolve(directory, value);
    try {
      accessSync(candidate, fsConstants.X_OK);
      return candidate;
    } catch {
      // Continue through PATH until the executable is found.
    }
  }
  return value;
}

function port(env: NodeJS.ProcessEnv, key: string, fallback: number): number {
  const value = Number(text(env, key) ?? fallback);
  if (!Number.isInteger(value) || value < 1 || value > 65_535) {
    throw new Error(`Puerto inválido en ${key}.`);
  }
  return value;
}

function modelIdentifier(value: string | undefined): string | undefined {
  return value && /^[a-z0-9][a-z0-9_.:-]{0,80}$/i.test(value) ? value : undefined;
}

export function agentModelRoutingConfiguration(
  env: NodeJS.ProcessEnv = process.env,
): AgentModelRoutingConfiguration {
  const complexModel = modelIdentifier(text(env, "SDD_MODEL_COMPLEX"));
  const boundedModel = modelIdentifier(text(env, "SDD_MODEL_BOUNDED"));
  const phaseModels = {
    requirements: modelIdentifier(text(env, "SDD_MODEL_REQUIREMENTS")),
    planning: modelIdentifier(text(env, "SDD_MODEL_PLANNING")),
    execution: modelIdentifier(text(env, "SDD_MODEL_EXECUTION")),
    testing: modelIdentifier(text(env, "SDD_MODEL_TESTING")),
    documentation: modelIdentifier(text(env, "SDD_MODEL_DOCUMENTATION")),
  };
  return Object.freeze({
    phaseModels: Object.freeze(phaseModels),
    ...(complexModel === undefined ? {} : { complexModel }),
    ...(boundedModel === undefined ? {} : { boundedModel }),
  });
}

export function clearResumeEventToken(env: NodeJS.ProcessEnv = process.env): void {
  delete env.SDD_RESUME_EVENT_TOKEN;
}

export function factoryConfiguration(env: NodeJS.ProcessEnv = process.env): FactoryConfiguration {
  const credentialDirectory = text(env, "SDD_CREDENTIAL_DIR")
    ?? join(text(env, "XDG_CONFIG_HOME") ?? join(homedir(), ".config"), "sdd-v4");
  const dataRoot = resolve(text(env, "SDD_DATA_DIR") ?? ".data");
  const studioDataRoot = resolve(
    text(env, "SDD_STUDIO_DATA_DIR") ?? join(dataRoot, "langgraph-studio"),
  );
  const timeoutValue = text(env, "SDD_AGENT_TIMEOUT_MS") ?? text(env, "SDD_COPILOT_TIMEOUT_MS");
  const timeoutMs = timeoutValue === undefined ? undefined : Number(timeoutValue);
  if (timeoutMs !== undefined && (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0)) {
    throw new Error("El timeout del runtime de agentes debe ser un entero positivo.");
  }
  const legacyTimeoutValue = text(env, "COPILOT_SESSION_TIMEOUT_MS") ?? text(env, "COPILOT_TIMEOUT_MS");
  const legacyTimeoutMs = legacyTimeoutValue === undefined ? undefined : Number(legacyTimeoutValue);
  const resolvedTimeoutMs = timeoutMs
    ?? (legacyTimeoutMs !== undefined
      && Number.isSafeInteger(legacyTimeoutMs)
      && legacyTimeoutMs > 0
      ? legacyTimeoutMs
      : undefined);
  const environment = Object.freeze(Object.fromEntries(
    Object.entries(env).filter((entry): entry is [string, string] =>
      typeof entry[1] === "string"
      && (/^SDD_(?:SKILL|MODEL)_/.test(entry[0]) || entry[0] === "EMBEDDING_PROVIDER"),
    ),
  ));
  const modelEnvironment = Object.freeze(Object.fromEntries(
    Object.entries(environment).filter(([key]) => key.startsWith("SDD_MODEL_")),
  ));
  const processEnvironment: ProcessEnvironmentConfiguration = Object.freeze({
    home: text(env, "HOME") ?? homedir(),
    ...(text(env, "LANG") === undefined ? {} : { language: text(env, "LANG")! }),
    ...(text(env, "PATH") === undefined ? {} : { path: text(env, "PATH")! }),
    ...(text(env, "PYTHONPATH") === undefined ? {} : { pythonPath: text(env, "PYTHONPATH")! }),
    ...(text(env, "DISPLAY") === undefined ? {} : { display: text(env, "DISPLAY")! }),
    ...(text(env, "WAYLAND_DISPLAY") === undefined ? {} : { waylandDisplay: text(env, "WAYLAND_DISPLAY")! }),
    ...(text(env, "XAUTHORITY") === undefined ? {} : { xauthority: text(env, "XAUTHORITY")! }),
    ...(text(env, "XDG_RUNTIME_DIR") === undefined ? {} : { runtimeDirectory: text(env, "XDG_RUNTIME_DIR")! }),
  });
  const resumeEventToken = text(env, "SDD_RESUME_EVENT_TOKEN");
  return Object.freeze({
    port: port(env, "SDD_PORT", 4123),
    uiPort: port(env, "SDD_UI_PORT", 5173),
    host: "127.0.0.1",
    dataRoot,
    studioDataRoot,
    credentialDirectory,
    testMode: text(env, "SDD_MCP_TEST_MODE") === "1",
    agentRuntime: text(env, "SDD_AGENT_RUNTIME") === "fixture" ? "fixture" : "copilot",
    requireDraftReview: text(env, "SDD_REQUIRE_DRAFT_REVIEW") === "1",
    ...(resumeEventToken === undefined ? {} : { resumeEventToken }),
    runtime: Object.freeze({
      copilotCliPath: resolveExecutablePath(
        text(env, "COPILOT_CLI_PATH") ?? "copilot",
        text(env, "PATH") ?? process.env.PATH ?? "",
      ),
      ...(resolvedTimeoutMs === undefined ? {} : { timeoutMs: resolvedTimeoutMs }),
      sandboxEnabled: text(env, "SDD_AGENT_SANDBOX") !== "0",
      sandboxRoot: resolve(text(env, "SDD_AGENT_SANDBOX_ROOT") ?? join(dataRoot, "agent-sandbox")),
      sandboxMaxOutputBytes: Number.isSafeInteger(Number(text(env, "SDD_AGENT_MAX_OUTPUT_BYTES")))
        && Number(text(env, "SDD_AGENT_MAX_OUTPUT_BYTES")) > 0
        ? Number(text(env, "SDD_AGENT_MAX_OUTPUT_BYTES"))
        : 120_000,
      refinementModel: text(env, "SDD_REFINEMENT_MODEL") ?? "auto",
      refinementPython: text(env, "SDD_REFINEMENT_PYTHON")
        ?? text(env, "SDD_HOST_PYTHON")
        ?? text(env, "MCP_SDD_PYTHON")
        ?? join(homedir(), ".cache", "sdd-v4", "refinement", "venv", "bin", "python"),
      refinementEntrypoint: resolve(import.meta.dirname, "../../agent_session/adapters/refinement/backend.py"),
      refinementCliDirectory: text(env, "SDD_REFINEMENT_CLI_DIR")
        ?? join(homedir(), ".cache", "sdd-v4", "refinement", "cli", "node_modules", ".bin"),
      ...(text(env, "DATABASE_URL") === undefined ? {} : { executionDatabaseUrl: text(env, "DATABASE_URL")! }),
      embeddingProvider: text(env, "EMBEDDING_PROVIDER") ?? "local",
      modelRouting: agentModelRoutingConfiguration(env),
      modelEnvironment,
      processEnvironment,
    }),
    mcpSdd: Object.freeze({
      repositoryPath: text(env, "SDD_PYTHON_DOMAIN_PATH") ?? resolve(import.meta.dirname, "../../mcp_sdd/python"),
      pythonPath: text(env, "SDD_HOST_PYTHON")
        ?? text(env, "SDD_REFINEMENT_PYTHON")
        ?? text(env, "MCP_SDD_PYTHON")
        ?? join(homedir(), ".cache", "sdd-v4", "refinement", "venv", "bin", "python"),
      ...(text(env, "DATABASE_URL") === undefined ? {} : { databaseUrl: text(env, "DATABASE_URL")! }),
      ...(text(env, "MCP_SDD_HOST_DATABASE_URL") === undefined ? {} : { hostDatabaseUrl: text(env, "MCP_SDD_HOST_DATABASE_URL")! }),
      embeddingProvider: text(env, "EMBEDDING_PROVIDER") ?? "local",
      processEnvironment,
    }),
    environment,
  });
}

export async function resolveRuntimeDatabase(
  config: FactoryConfiguration,
  credentials: { runtimeDatabaseUrl(): Promise<string | null> },
): Promise<FactoryConfiguration> {
  if (config.testMode || config.mcpSdd.databaseUrl) return config;
  const databaseUrl = await credentials.runtimeDatabaseUrl();
  if (!databaseUrl) return config;
  return Object.freeze({
    ...config,
    mcpSdd: Object.freeze({ ...config.mcpSdd, databaseUrl }),
    runtime: Object.freeze({ ...config.runtime, executionDatabaseUrl: databaseUrl }),
  });
}
