import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { delimiter } from 'node:path';
import type { CurrentToolMetadata, CustomAgentConfig, SessionConfig } from '@github/copilot-sdk';
import { parseAgentDocument } from '../agents/agentFrontmatter';
import { compileSdkAgentPrompt } from './sdkInstructionCompiler';
import type { McpSddRuntimeConfig } from '../mcp/mcpSddRuntimeContract';

export const REQUIRED_AGENTS = ['agent_plugin_sdd', 'sdd-requirements', 'sdd-task-plan', 'agent-test', 'execute-agent'] as const;
export const REQUIRED_SKILL = 'sdd-session';
export const REQUIRED_MCP_SERVER = 'mcp-sdd';
export const HOST_ONLY_ENV_KEYS = ['MCP_SDD_HOST_DATABASE_URL', 'MCP_SDD_HOST_USER_ID'] as const;

export function environmentForAgentRuntime(source: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const environment = Object.fromEntries(Object.entries(source)
    .filter((entry): entry is [string, string] => entry[1] !== undefined && !HOST_ONLY_ENV_KEYS.includes(entry[0] as typeof HOST_ONLY_ENV_KEYS[number])));
  for (const key of ['NODE_OPTIONS', 'NODE_CHANNEL_FD', 'NODE_CHANNEL_SERIALIZATION_MODE',
    'VSCODE_ESM_ENTRYPOINT', 'VSCODE_INSPECTOR_OPTIONS', 'VSCODE_HANDLES_UNCAUGHT_ERRORS',
    'VSCODE_CRASH_REPORTER_PROCESS_TYPE', 'VSCODE_CODE_CACHE_PATH', 'ELECTRON_NO_ATTACH_CONSOLE']) {
    delete environment[key];
  }
  return environment;
}

const WORKSPACE_READ_TOOLS = ['view', 'grep', 'rg', 'glob', 'skill'];
const MCP_READ_TOOLS = [
  'resolve_project', 'get_project_context', 'list_changes', 'get_testing_capability',
  'get_next_sdd_phase', 'get_change_proposal', 'get_requirement', 'list_requirements',
  'get_specification', 'list_specifications', 'get_spec_context',
  'get_architecture_decision', 'get_design_context', 'get_task_plan', 'list_task_plans',
  'list_tasks', 'get_task', 'get_next_task', 'get_task_context',
  'get_verification_context', 'get_archive_record', 'get_traceability',
  'get_artifact_history', 'get_change_context', 'search_knowledge', 'list_task_tests',
  'semantic_search_knowledge', 'get_embedding_status',
];
const ROLE_MCP_WRITES: Record<string, readonly string[]> = {
  'sdd-requirements': [
    'register_project', 'create_change', 'update_change_phase',
    'record_exploration_note', 'create_open_question', 'answer_open_question',
    'create_change_proposal', 'update_change_proposal', 'create_requirement',
    'update_requirement', 'delete_requirement', 'create_specification', 'update_specification',
    'delete_specification',
    'create_acceptance_scenario', 'create_business_rule', 'approve_specification',
    'create_amendment',
  ],
  'sdd-task-plan': [
    'create_architecture_decision', 'update_architecture_decision',
    'create_design_component', 'create_design_constraint', 'record_risk',
    'create_task_plan', 'create_task', 'update_task', 'delete_task', 'create_subtask',
    'create_task_dependency', 'create_verification_step', 'approve_task_plan',
  ],
  'agent-test': ['propose_task_test'],
  'execute-agent': [
    'update_task_status', 'record_implementation_progress',
    'create_verification_report', 'record_finding', 'record_evidence',
    'create_archive_record', 'create_relation',
  ],
};

const HUMAN_DECISION_TOOLS = new Set([
  'revoke_requirements', 'mcp-sdd-revoke_requirements',
  'record_human_validation', 'approve_requirement', 'accept_final_validation',
  'mcp-sdd-record_human_validation', 'mcp-sdd-approve_requirement', 'mcp-sdd-accept_final_validation',
]);

export function validateAllowedExternalTools(names: readonly string[]): string[] {
  const seen = new Set<string>();
  const reserved = new Set(['view', 'grep', 'rg', 'glob', 'skill', 'task', 'edit', 'create', 'apply_patch', 'sdd_run_approved_tasks', 'sdd_registry_search', 'sdd_execute_check']);
  for (const name of names) {
    if (!name.trim() || name !== name.trim() || name.includes('*')) {
      throw new Error(`Tool externa inválida; se requiere un nombre exacto sin comodines: ${name}`);
    }
    if (seen.has(name)) throw new Error(`Tool externa duplicada: ${name}`);
    if (reserved.has(name) || name.startsWith(`${REQUIRED_MCP_SERVER}-`)
      || HUMAN_DECISION_TOOLS.has(name)
      || /^(?:bash|shell|terminal|run_in_terminal|powershell|cmd|run_terminal_command)$/i.test(name)) {
      throw new Error(`Tool externa reservada o denegada: ${name}`);
    }
    seen.add(name);
  }
  return [...seen];
}

export function toolsForSddRole(name: string, allowedExternalTools: readonly string[] = [], includeChecks = false, includeScheduler = false): string[] {
  const builtins = name === 'agent_plugin_sdd' ? ['task']
    : name === 'execute-agent' ? ['edit', 'create', 'apply_patch'] : [];
  return [...WORKSPACE_READ_TOOLS, ...builtins, ...(includeScheduler && name === 'agent_plugin_sdd' ? ['sdd_run_approved_tasks'] : []), ...(includeChecks && name === 'execute-agent' ? ['sdd_execute_check'] : []),
    ...[...MCP_READ_TOOLS, ...(ROLE_MCP_WRITES[name] ?? [])]
      .map((tool) => `${REQUIRED_MCP_SERVER}-${tool}`), ...allowedExternalTools];
}

export function sddSessionAllowedTools(
  agents: readonly CustomAgentConfig[],
  allowedExternalTools: readonly string[] = [],
  includeRegistrySearch = false,
): string[] {
  const external = validateAllowedExternalTools(allowedExternalTools);
  const result = new Set<string>();
  for (const agent of agents) for (const tool of agent.tools ?? []) result.add(tool);
  for (const tool of external) result.add(tool);
  if (includeRegistrySearch) result.add('sdd_registry_search');
  return [...result];
}

export interface SddCapabilitySnapshot {
  agents: Array<{ name: string; skills?: string[]; tools?: string[] }>;
  skills: Array<{ name: string; enabled: boolean; path?: string; pluginName?: string }>;
  plugins: Array<{ name: string; enabled: boolean; version?: string }>;
  mcpTools: Array<{ name: string }>;
  activeTools: CurrentToolMetadata[] | null;
  currentAgent?: string;
}

/** Shared create/resume gate. Optional SDK tool introspection is checked when present. */
export function verifySddSessionCapabilities(snapshot: SddCapabilitySnapshot, expected: {
  extensionPath: string;
  currentAgent?: string;
  pluginVersion: string;
  mcpToolNames: readonly string[];
  agents: readonly CustomAgentConfig[];
  sessionAllowedTools: readonly string[];
}): void {
  for (const name of REQUIRED_AGENTS) {
    if (snapshot.agents.filter((agent) => agent.name === name).length !== 1) {
      throw new Error(`El agente SDD ${name} está ausente o duplicado en la sesión.`);
    }
  }
  if (snapshot.skills.filter((item) => item.name === REQUIRED_SKILL && item.enabled).length !== 1) {
    throw new Error(`La skill SDD ${REQUIRED_SKILL} está ausente o duplicada en la sesión.`);
  }
  if (snapshot.plugins.filter((item) => item.name === 'plugin-sdd-v02' && item.enabled).length !== 1) {
    throw new Error('El plugin SDD está ausente o duplicado en la sesión SDK.');
  }
  const agentNames = snapshot.agents.map((agent) => agent.name);
  const missingAgents = REQUIRED_AGENTS.filter((name) => !agentNames.includes(name));
  if (missingAgents.length) throw new Error(`Agentes SDD ausentes en la sesión: ${missingAgents.join(', ')}`);
  if (snapshot.currentAgent !== (expected.currentAgent ?? REQUIRED_AGENTS[0])) throw new Error('El agente coordinador SDD no quedó seleccionado.');
  const skill = snapshot.skills.find((item) => item.name === REQUIRED_SKILL && item.enabled);
  if (!skill) throw new Error(`Skill SDD ausente en la sesión: ${REQUIRED_SKILL}`);
  if (skill.path !== join(expected.extensionPath, 'skills', REQUIRED_SKILL, 'SKILL.md')
    || skill.pluginName !== 'plugin-sdd-v02') throw new Error('La skill SDD está sombreada por otra fuente.');
  for (const name of REQUIRED_AGENTS) {
    const actual = snapshot.agents.find((agent) => agent.name === name)!;
    if (!actual.skills?.includes(REQUIRED_SKILL)) throw new Error(`El agente ${name} no recibió la skill SDD.`);
    const configured = expected.agents.find((agent) => agent.name === name);
    if (actual.tools && configured?.tools) {
      const expectedTools = [...new Set(configured.tools)].sort();
      if ([...actual.tools].sort().join('\0') !== expectedTools.join('\0')) {
        throw new Error(`La lista de herramientas del agente ${name} no coincide con su rol SDD.`);
      }
    }
  }
  const roleTools = expected.agents.flatMap((agent) => agent.tools ?? []);
  const missingSessionTools = [...new Set(roleTools)].filter((name) => !expected.sessionAllowedTools.includes(name));
  if (missingSessionTools.length) throw new Error(`La allowlist de sesión omite tools asignadas a roles: ${missingSessionTools.join(', ')}`);
  if (snapshot.activeTools === null) throw new Error('El SDK no devolvió metadata de tools tras inicializar el catálogo de sesión.');
  const unexpectedActiveTools = snapshot.activeTools.filter((tool) => {
    const names = [tool.name, tool.namespacedName].filter((name): name is string => Boolean(name));
    if (tool.mcpServerName === REQUIRED_MCP_SERVER && tool.mcpToolName) {
      names.push(`${REQUIRED_MCP_SERVER}-${tool.mcpToolName}`);
    }
    return !names.some((name) => expected.sessionAllowedTools.includes(name));
  }).map((tool) => tool.name);
  if (unexpectedActiveTools.length) throw new Error(`La sesión ofrece tools fuera de la allowlist global: ${unexpectedActiveTools.join(', ')}`);
  const plugin = snapshot.plugins.find((item) => item.name === 'plugin-sdd-v02' && item.enabled);
  if (!plugin) throw new Error('El plugin SDD no figura como instalado y activo en la sesión SDK.');
  if (plugin.version !== expected.pluginVersion) throw new Error('La versión del plugin cargado por el SDK no coincide con el paquete.');
  const actualMcp = snapshot.mcpTools.map((tool) => tool.name);
  if (new Set(actualMcp).size !== actualMcp.length) throw new Error('MCP-SDD expone nombres de tools duplicados.');
  if (!actualMcp.length) throw new Error('MCP-SDD está conectado sin herramientas visibles en la sesión.');
  const expectedMcp = expected.mcpToolNames.map((name) => name.slice(name.lastIndexOf(':') + 1));
  if (expectedMcp.some((name) => !name)) throw new Error('El catálogo esperado MCP-SDD contiene un nombre de tool vacío.');
  if (new Set(expectedMcp).size !== expectedMcp.length) {
    throw new Error('El catálogo esperado MCP-SDD contiene nombres duplicados o colisionados tras normalizar el prefijo.');
  }
  const missing = expectedMcp.filter((name) => !actualMcp.includes(name));
  if (missing.length) throw new Error(`Herramientas MCP-SDD ausentes en la sesión: ${missing.join(', ')}`);
  const unexpected = actualMcp.filter((name) => !expectedMcp.includes(name));
  if (unexpected.length) throw new Error(`MCP-SDD expone herramientas fuera de la allowlist: ${unexpected.join(', ')}`);
}

export interface SddSessionPaths {
  extensionPath: string;
  workingDirectory: string;
  additionalDirectories: string[];
  pluginDirectories: string[];
  skillDirectories: string[];
}

function uniqueExistingDirectories(paths: readonly string[]): string[] {
  const result: string[] = [];
  for (const path of paths) {
    if (!isAbsolute(path) || !existsSync(path) || !statSync(path).isDirectory()) {
      throw new Error(`Directorio SDD inexistente o no absoluto: ${path}`);
    }
    const normalized = resolve(path);
    if (!result.includes(normalized)) result.push(normalized);
  }
  return result;
}

export function buildSessionPaths(
  extensionPath: string,
  workspaceRoots: readonly string[],
  extraPluginDirectories: readonly string[],
  extraSkillDirectories: readonly string[],
): SddSessionPaths {
  if (workspaceRoots.length === 0) throw new Error('Abre una carpeta de workspace antes de activar SDD.');
  const roots = uniqueExistingDirectories(workspaceRoots);
  const bundled = uniqueExistingDirectories([extensionPath]);
  const plugins = uniqueExistingDirectories([extensionPath, ...extraPluginDirectories]);
  const skills = uniqueExistingDirectories([join(extensionPath, 'skills'), ...extraSkillDirectories]);
  if (!existsSync(join(bundled[0], 'plugin.json'))) throw new Error('Falta plugin.json en la extensión SDD.');
  if (!existsSync(join(skills[0], REQUIRED_SKILL, 'SKILL.md'))) throw new Error('Falta la skill SDD obligatoria.');
  return {
    extensionPath: bundled[0],
    workingDirectory: roots[0],
    additionalDirectories: roots.slice(1),
    pluginDirectories: plugins,
    skillDirectories: skills,
  };
}

export function loadSddAgents(extensionPath: string, overlayDirectory?: string, allowedExternalTools: readonly string[] = [], includeChecks = false, includeScheduler = false): CustomAgentConfig[] {
  const external = validateAllowedExternalTools(allowedExternalTools);
  const extraNames = overlayDirectory && existsSync(overlayDirectory)
    ? readdirSync(overlayDirectory).filter((fileName) => fileName.endsWith('.agent.md'))
      .map((fileName) => fileName.slice(0, -'.agent.md'.length))
      .filter((name) => !REQUIRED_AGENTS.includes(name as typeof REQUIRED_AGENTS[number]))
    : [];
  return [...REQUIRED_AGENTS, ...extraNames].map((name) => {
    const packaged = join(extensionPath, 'com.github.copilot', 'agents', `${name}.agent.md`);
    const overlay = overlayDirectory && join(overlayDirectory, `${name}.agent.md`);
    const path = overlay && existsSync(overlay) ? overlay : packaged;
    const { frontmatter, body } = parseAgentDocument(readFileSync(path, 'utf8'));
    if (frontmatter.name !== name || !frontmatter.description || !body.trim()) {
      throw new Error(`Definición de agente SDD inválida: ${path}`);
    }
    return {
      name,
      description: frontmatter.description,
      // Agent-specific SDK names; unknown overlays default to read-only tools.
      tools: toolsForSddRole(name, external, includeChecks, includeScheduler),
      prompt: compileSdkAgentPrompt(name, body),
      skills: [REQUIRED_SKILL],
    };
  });
}

export function buildSddSessionConfig(
  paths: SddSessionPaths,
  mcp: McpSddRuntimeConfig,
  agents: CustomAgentConfig[],
  options: { allowedExternalTools?: readonly string[]; includeRegistrySearch?: boolean } = {},
): SessionConfig {
  if (!mcp.repoPath || !isAbsolute(mcp.repoPath)) throw new Error('Configura la ruta absoluta de MCP-SDD.');
  const allowedExternalTools = validateAllowedExternalTools(options.allowedExternalTools ?? []);
  const availableTools = sddSessionAllowedTools(agents, allowedExternalTools, options.includeRegistrySearch);
  const mcpToolNames = [...new Set(agents.flatMap((agent) => agent.tools ?? [])
    .filter((name) => name.startsWith(`${REQUIRED_MCP_SERVER}-`))
    .map((name) => name.slice(REQUIRED_MCP_SERVER.length + 1)))];
  return {
    workingDirectory: paths.workingDirectory,
    systemMessage: { mode: 'append', content: 'En la conversación de producto actúas como coordinador SDD. Si recibes una tarea reservada por el host eres execute-agent: implementa únicamente esa tarea, sin delegar. En las demás conversaciones no delegues en agent_plugin_sdd: ese sería otro coordinador y no puede hacer delegación anidada. Para crear o editar requisitos y cambios delega DIRECTAMENTE mediante task en sdd-requirements. Para planes delega directamente en sdd-task-plan. Las implementaciones reservadas pertenecen a execute-agent y al scheduler del host. No confundas terminar una conversación con haber persistido o validado el resultado.' },
    additionalDirectories: paths.additionalDirectories,
    pluginDirectories: paths.pluginDirectories,
    skillDirectories: paths.skillDirectories,
    enableConfigDiscovery: true,
    availableTools,
    mcpServers: {
      [REQUIRED_MCP_SERVER]: {
        type: 'local',
        command: mcp.pythonCommand,
        args: ['-m', mcp.moduleName, ...mcp.additionalArgs],
        workingDirectory: mcp.repoPath,
        env: { PYTHONPATH: [join(mcp.repoPath, 'src'), process.env.PYTHONPATH].filter(Boolean).join(delimiter) },
        tools: mcpToolNames,
        timeout: mcp.healthTimeoutMs,
      },
    },
    customAgents: agents,
    agent: REQUIRED_AGENTS[0],
    hooks: {
      onPreToolUse: (input, invocation) => {
        if (HUMAN_DECISION_TOOLS.has(input.toolName)) {
          return { permissionDecision: 'deny', permissionDecisionReason: 'La decisión humana se registra fuera de las tools del agente.' };
        }
        if (/^(?:bash|shell|terminal|run_in_terminal)$/i.test(input.toolName)) {
          return { permissionDecision: 'deny', permissionDecisionReason: 'Shell sin aislamiento verificable en la sesión SDD.' };
        }
        if (!availableTools.includes(input.toolName)) {
          return { permissionDecision: 'deny', permissionDecisionReason: 'La herramienta no está admitida por la allowlist global de la sesión SDD.' };
        }
        if (input.toolName === 'sdd_run_approved_tasks' && input.sessionId !== invocation.sessionId) {
          return { permissionDecision: 'deny', permissionDecisionReason: 'Solo el coordinador puede iniciar el scheduler del host.' };
        }
        if (input.toolName === 'sdd_execute_check' && input.sessionId === invocation.sessionId) {
          return { permissionDecision: 'deny', permissionDecisionReason: 'Los checks solo pueden solicitarse desde un subagente de ejecución.' };
        }
        return undefined;
      },
    },
    onPermissionRequest: async () => ({ kind: 'reject' }),
  };
}
