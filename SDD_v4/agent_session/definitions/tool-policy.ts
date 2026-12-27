import type { AgentToolPolicy } from "@sdd-v4/domain";
import { resolve } from "node:path";

export type CopilotMcpServerConfig = {
  type: "local";
  command: string;
  args: string[];
  tools: string[];
  env?: Record<string, string>;
  workingDirectory?: string;
};

const nativeTools = new Set(["view", "grep", "glob", "create", "edit", "apply_patch", "bash"]);
const mcpCatalog: Record<string, CopilotMcpServerConfig> = {
  playwright: {
    type: "local",
    command: "npx",
    args: ["--yes", "@playwright/mcp@0.0.88", "--headless", "--isolated"],
    tools: ["*"],
  },
  "computer-use": {
    type: "local",
    command: "computer-use-mcp",
    args: [],
    tools: ["*"],
  },
};
const permissionPattern = /^(?:read|write|memory|url(?:\([^\r\n]*\))?|shell\([^\r\n]*\)|[a-z][a-z0-9-]*(?:\([^\r\n]*\))?)$/i;

export function validateAgentToolPolicy(policy: AgentToolPolicy): AgentToolPolicy {
  if (!policy || !Array.isArray(policy.tools) || !Array.isArray(policy.allow)
    || !Array.isArray(policy.deny) || !Array.isArray(policy.mcpServers)) {
    throw new Error("La política de herramientas debe declarar tools, allow, deny y mcpServers como listas.");
  }
  for (const tool of policy.tools) {
    if (typeof tool !== "string" || !/^[a-z][a-z0-9_-]*(?:\/[a-zA-Z0-9_*.-]+)?$/i.test(tool)) {
      throw new Error(`Nombre de herramienta Copilot inválido: ${String(tool)}.`);
    }
    if (!nativeTools.has(tool) && !Object.keys(mcpCatalog).some((server) => tool.startsWith(`${server}/`))) {
      throw new Error(`Herramienta fuera del catálogo SDD_v4: ${tool}.`);
    }
  }
  for (const pattern of [...policy.allow, ...policy.deny]) {
    if (typeof pattern !== "string" || !permissionPattern.test(pattern)) {
      throw new Error(`Patrón de permiso Copilot inválido: ${String(pattern)}.`);
    }
    const server = pattern.match(/^([a-z][a-z0-9-]*)(?:\(|$)/i)?.[1]?.toLowerCase();
    if (server && !["read", "write", "memory", "url", "shell", ...Object.keys(mcpCatalog)].includes(server)) {
      throw new Error(`Servidor MCP de permiso fuera del catálogo SDD_v4: ${server}.`);
    }
  }
  for (const server of policy.mcpServers) {
    if (typeof server !== "string" || !mcpCatalog[server]) {
      throw new Error(`Servidor MCP fuera del catálogo SDD_v4: ${String(server)}.`);
    }
  }
  const enabled = new Set(policy.mcpServers);
  for (const tool of policy.tools) {
    const server = tool.split("/", 1)[0]!;
    if (tool.includes("/") && !enabled.has(server)) {
      throw new Error(`La herramienta ${tool} requiere el servidor MCP ${server} en mcpServers.`);
    }
  }
  return {
    tools: [...new Set(policy.tools)],
    allow: [...new Set(policy.allow)],
    deny: [...new Set(policy.deny)],
    mcpServers: [...new Set(policy.mcpServers)],
  };
}

export function copilotMcpServers(
  policy: AgentToolPolicy,
  workingDirectory?: string,
  discovered: Readonly<Record<string, CopilotMcpServerConfig>> = {},
): Record<string, CopilotMcpServerConfig> {
  const validated = validateAgentToolPolicy(policy);
  return Object.fromEntries(validated.mcpServers.map((name) => {
    if (name === "computer-use" && !discovered[name]) {
      throw new Error("computer-use requiere la definición builtin descubierta desde Copilot CLI.");
    }
    return [name, {
    ...structuredClone(discovered[name] ?? mcpCatalog[name]!),
    ...(name === "playwright" && workingDirectory
      ? { env: { npm_config_cache: resolve(workingDirectory, ".sdd-agent/npm-cache") } }
      : {}),
    }];
  }));
}

export function isAgentToolAllowed(policy: AgentToolPolicy, toolName: string): boolean {
  const validated = validateAgentToolPolicy(policy);
  return sdkAgentTools(validated).some((tool) => tool === toolName || (tool.endsWith("*") && toolName.startsWith(tool.slice(0, -1))));
}

export function sdkSessionToolFilters(
  policy: AgentToolPolicy,
  mcpToolNames: Readonly<Record<string, readonly string[]>> = {},
): string[] {
  return validateAgentToolPolicy(policy).tools.flatMap((tool) => {
    if (!tool.endsWith("/*")) return [`builtin:${nativeRuntimeName(tool)}`];
    const server = tool.slice(0, -2);
    return (mcpToolNames[server] ?? []).map((name) => `mcp:${server}-${name}`);
  });
}

export function sdkAgentTools(policy: AgentToolPolicy): string[] {
  return validateAgentToolPolicy(policy).tools.map((tool) => tool.endsWith("/*")
    ? `${tool.slice(0, -1).replace(/\/$/u, "-")}*`
    : nativeRuntimeName(tool));
}

function nativeRuntimeName(tool: string): string {
  return tool === "grep" ? "rg" : tool;
}

export function isAgentMcpToolAllowed(policy: AgentToolPolicy, serverName: string, toolName: string): boolean {
  const validated = validateAgentToolPolicy(policy);
  return validated.mcpServers.includes(serverName)
    && validated.tools.some((tool) => tool === `${serverName}/${toolName}` || tool === `${serverName}/*`);
}

export function isPermissionAllowed(policy: AgentToolPolicy, request: {
  kind: string;
  fullCommandText?: string;
  commandSegments?: Array<{ fullCommandText?: string }>;
  serverName?: string;
  toolName?: string;
}): boolean {
  const allows = validateAgentToolPolicy(policy).allow;
  const denies = validateAgentToolPolicy(policy).deny;
  const shellCommands = request.kind === "shell"
    ? (request.commandSegments?.map((segment) => segment.fullCommandText).filter((value): value is string => Boolean(value))
      ?? [])
    : [];
  if (request.kind === "shell" && shellCommands.length === 0 && request.fullCommandText) {
    shellCommands.push(request.fullCommandText);
  }
  const shellMatches = (pattern: string, command: string): boolean => {
    const body = pattern.match(/^shell\((.*)\)$/i)?.[1];
    if (!body) return false;
    if (body.endsWith(":*")) return command === body.slice(0, -2)
      || command.startsWith(`${body.slice(0, -2)} `);
    return command === body || command.startsWith(`${body} `);
  };
  const matchesNonShell = (pattern: string): boolean => {
    if (pattern === request.kind) return true;
    if (request.kind === "mcp" && request.serverName && request.toolName) {
      return pattern === request.serverName || pattern === `${request.serverName}(${request.toolName})`;
    }
    return false;
  };
  if (request.kind !== "shell") return !denies.some(matchesNonShell) && allows.some(matchesNonShell);
  if (shellCommands.length === 0) return false;
  // SDK commandSegments are the units Copilot asks the host to approve. Requiring
  // every segment to match an allow rule prevents a benign segment from masking
  // an unapproved command in a compound shell request.
  return shellCommands.every((command) => !denies.some((pattern) => shellMatches(pattern, command))
    && allows.some((pattern) => shellMatches(pattern, command)));
}

export function canAgentPermissionBeAutoApproved(
  policy: AgentToolPolicy,
  request: Parameters<typeof isPermissionAllowed>[1] & { managedApprovalRequired?: boolean },
  invocation: { managedSettingsEnabled?: boolean; hostAutoApprovalAllowed?: boolean },
  outerSandboxEnforced: boolean,
): boolean {
  if (invocation.managedSettingsEnabled === true || request.managedApprovalRequired === true) return false;
  const approvalAuthority = invocation.hostAutoApprovalAllowed === true || outerSandboxEnforced;
  return approvalAuthority && isPermissionAllowed(policy, request);
}

