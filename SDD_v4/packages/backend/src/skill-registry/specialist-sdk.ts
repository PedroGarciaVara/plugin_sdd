import { CopilotClient, RuntimeConnection } from "@microsoft/copilot-sdk";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import {
  agentChildProcessEnvironment,
  resolveExecutablePath,
  type AgentRuntimeConfiguration,
} from "../factory_software/configuration/index.js";
import { sandboxCommand, sandboxHealth } from "../factory_software/sandbox.js";

type CopilotEvent = {
  type?: string;
  data?: {
    content?: unknown;
    message?: { content?: unknown };
    sessionId?: unknown;
    toolName?: unknown;
    mcpServerName?: unknown;
    mcpToolName?: unknown;
    success?: unknown;
    error?: { code?: unknown };
  };
};

export const CODEBASE_MEMORY_SERVER = "codebase-memory-mcp";
export const CODEBASE_MEMORY_READ_TOOLS = [
  "search_graph",
  "query_graph",
  "trace_path",
  "get_code_snippet",
  "get_graph_schema",
  "get_architecture",
  "search_code",
  "list_projects",
  "index_status",
  "detect_changes",
] as const;

export async function runSpecialistSession(input: {
  runtimeConfiguration: AgentRuntimeConfiguration;
  pluginRoot: string;
  role: "context" | "skills";
  instructionsFile: string;
  payload: unknown;
  projectRoot?: string;
}): Promise<{ output: string; sessionId: string; toolsUsed: string[] }> {
  const health = await sandboxHealth(input.runtimeConfiguration);
  if (!health.available) throw new Error(`Sandbox ${input.role} no disponible: ${health.detail}`);
  const root = await mkdtemp(join(tmpdir(), `sdd-${input.role}-agent-`));
  const events: CopilotEvent[] = [];
  let toolCallObserved = false;
  const deniedToolNames = new Set<string>();
  const permissionAudit: string[] = [];
  const usedMcpTools = new Set<string>();
  const environment = agentChildProcessEnvironment(input.runtimeConfiguration);
  environment.HOME ??= input.runtimeConfiguration.processEnvironment?.home ?? "";
  environment.PATH = [join(input.pluginRoot, "node_modules/.bin"), environment.PATH]
    .filter(Boolean).join(delimiter);
  const projectRoot = resolve(input.projectRoot || input.pluginRoot);
  const codebaseCommand = resolveExecutablePath("codebase-memory-mcp", environment.PATH);
  const codebaseCache = join(environment.HOME || input.runtimeConfiguration.processEnvironment?.home || tmpdir(), ".cache", "codebase-memory-mcp");
  const persistentCodebaseCache = existsSync(codebaseCache);
  const runtime = sandboxCommand(
    input.runtimeConfiguration,
    root,
    input.runtimeConfiguration.copilotCliPath,
    [],
    input.role === "context" ? {
      readOnlyRoots: [projectRoot],
      ...(persistentCodebaseCache ? { readWriteRoots: [codebaseCache] } : {}),
    } : {},
  );
  const client = new CopilotClient({
    mode: "coding-agent",
    runtime: RuntimeConnection.forSpawnedStdio({
      path: runtime.command === "bwrap" ? resolveExecutablePath("bwrap", environment.PATH) : runtime.command,
      args: runtime.args,
      env: environment,
      workingDirectory: root,
    }),
    clientInfo: {
      applicationName: `sdd-v4-${input.role}-agent`,
      applicationVersion: "4.0.0",
    },
  });
  try {
    const definition = await readFile(resolve(input.pluginRoot, input.instructionsFile), "utf8");
    const systemPrompt = definition.replace(/^---\r?\n[\s\S]*?\r?\n---\s*/u, "").trim();
    const allowedMcpToolNames = new Set<string>();
    await client.start();
    const session = await client.createSession({
      sessionId: `sdd-${input.role}-${randomUUID()}`,
      model: "auto",
      workingDirectory: root,
      enableConfigDiscovery: false,
      systemMessage: { mode: "append", content: systemPrompt },
      tools: { availableTools: [] },
      mcp: {
        servers: input.role === "context" ? {
          [CODEBASE_MEMORY_SERVER]: {
            type: "stdio",
            command: codebaseCommand,
            args: [],
            workingDirectory: projectRoot,
            tools: [...CODEBASE_MEMORY_READ_TOOLS],
            timeout: 15_000,
            env: {
              ...environment,
              CBM_ALLOWED_ROOT: projectRoot,
              CBM_CACHE_DIR: persistentCodebaseCache ? codebaseCache : join(root, ".codebase-memory-cache"),
              CBM_LOG_LEVEL: "warn",
            },
          },
        } : {},
        disabledServers: ["computer-use", "github-mcp-server", "WorkIQ", "browser-use", "github-copilot-browser"],
      },
      permissions: {
        mode: "manual",
        sandbox: { enabled: false },
        onRequest: (request) => {
          const requestedTool = request.kind === "mcp" && request.toolName.startsWith(`${CODEBASE_MEMORY_SERVER}-`)
            ? request.toolName.slice(`${CODEBASE_MEMORY_SERVER}-`.length)
            : request.kind === "mcp"
              ? request.toolName
              : "";
          const allowed = request.kind === "mcp"
            && request.serverName === CODEBASE_MEMORY_SERVER
            && allowedMcpToolNames.has(requestedTool);
          permissionAudit.push(`${request.kind}:${"serverName" in request ? request.serverName : ""}/${"toolName" in request ? request.toolName : ""}:${allowed}`);
          return allowed ? { kind: "approve-once" as const } : { kind: "reject" as const };
        },
      },
      hooks: {
        handlers: {
          onPreToolUse: (request) => {
            const toolName = typeof request.toolName === "string" ? request.toolName : "";
            const allowedName = toolName.startsWith(`mcp:${CODEBASE_MEMORY_SERVER}-`)
              ? toolName.slice(`mcp:${CODEBASE_MEMORY_SERVER}-`.length)
              : toolName.startsWith(`${CODEBASE_MEMORY_SERVER}-`)
                ? toolName.slice(`${CODEBASE_MEMORY_SERVER}-`.length)
                : toolName;
            if (input.role === "context" && allowedMcpToolNames.has(allowedName)) return undefined;
            toolCallObserved = true;
            deniedToolNames.add(`hook:${toolName || `unidentified:${Object.keys(request).join("|")}`}`);
            return {
              permissionDecision: "deny" as const,
              permissionDecisionReason: input.role === "context"
                ? "El agente de contexto solo puede consultar codebase-memory-mcp."
                : "El agente skills no recibe herramientas.",
            };
          },
        },
      },
      events: {
        onEvent: (event) => {
          const item = event as CopilotEvent;
          if (item.type === "tool.execution_start") {
            const server = item.data?.mcpServerName;
            const mcpTool = item.data?.mcpToolName;
            if (server === CODEBASE_MEMORY_SERVER && typeof mcpTool === "string" && allowedMcpToolNames.has(mcpTool)) {
              usedMcpTools.add(mcpTool);
            } else {
              toolCallObserved = true;
              deniedToolNames.add(`event:${String(server ?? "builtin")}/${String(mcpTool ?? item.data?.toolName ?? "unknown")}`);
            }
          }
          events.push(item);
        },
      },
    });
    if (input.role === "context") {
      const liveServer = (await session.rpc.mcp.list()).servers.find((server) => server.name === CODEBASE_MEMORY_SERVER);
      if (!liveServer || liveServer.status !== "connected") {
        throw new Error(`codebase-memory-mcp no quedó conectado (${liveServer?.status ?? "ausente"}).`);
      }
      const tools = await session.rpc.mcp.listTools({ serverName: CODEBASE_MEMORY_SERVER });
      const exposed = tools.tools.map((tool) => tool.name);
      for (const name of CODEBASE_MEMORY_READ_TOOLS) {
        if (exposed.includes(name)) allowedMcpToolNames.add(name);
      }
      if (allowedMcpToolNames.size === 0) {
        throw new Error("codebase-memory-mcp no expuso herramientas de consulta permitidas.");
      }
      await session.rpc.options.update({
        tools: {
          availableTools: [...allowedMcpToolNames].map((name) => `mcp:${CODEBASE_MEMORY_SERVER}-${name}`),
        },
      });
    }
    await session.sendAndWait({ prompt: JSON.stringify(input.payload) }, 90_000);
    if (toolCallObserved) {
      throw new Error(`El agente ${input.role} intentó usar herramientas no asignadas: ${[...deniedToolNames].join(", ")}.`);
    }
    let output = "";
    let observedSessionId = session.sessionId;
    for (const event of events) {
      if (event.type === "session.start" && typeof event.data?.sessionId === "string") {
        observedSessionId = event.data.sessionId;
      }
      const content = event.data?.content ?? event.data?.message?.content;
      if ((event.type === "assistant.message" || event.type === "assistant.final") && typeof content === "string") {
        output = content;
      }
    }
    if (!output.trim()) {
      const observedTools = events
        .filter((event) => event.type === "tool.execution_start")
        .map((event) => `${String(event.data?.mcpServerName ?? "builtin")}/${String(event.data?.mcpToolName ?? event.data?.toolName ?? "unknown")}`);
      const messageShapes = events.filter((event) => event.type === "assistant.message" || event.type === "assistant.final")
        .map((event) => {
          const value = event.data?.content ?? event.data?.message?.content;
          return `${event.type}:${typeof value}:${typeof value === "string" ? value.length : "non-string"}`;
        });
      const toolOutcomes = events.filter((event) => event.type === "tool.execution_complete")
        .map((event) => `${String(event.data?.mcpToolName ?? "tool")}:${String(event.data?.success)}:${String(event.data?.error?.code ?? "")}`);
      throw new Error(`El agente ${input.role} no devolvió mensaje final (mensajes: ${messageShapes.join(", ")}; herramientas: ${observedTools.join(", ")}; permisos: ${permissionAudit.join(", ")}; resultados: ${toolOutcomes.join(", ")}).`);
    }
    return { output, sessionId: observedSessionId, toolsUsed: [...usedMcpTools] };
  } finally {
    try { await client.stop(); } catch { /* Preserve specialist result. */ }
    await rm(root, { recursive: true, force: true });
  }
}
