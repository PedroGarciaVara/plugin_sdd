export interface AgentFrontmatter {
  name: string;
  description: string;
  model?: string;
  tools: string[];
  agents: string[];
}

export interface ParsedAgent {
  frontmatter: AgentFrontmatter;
  body: string;
}

export interface AgentValidation {
  valid: boolean;
  errors: string[];
}

export interface AgentSavePayload {
  agent: AgentFrontmatter;
  body: string;
}

export type AgentSavePayloadResult =
  | { valid: true; value: AgentSavePayload }
  | { valid: false; errors: string[] };

const SAFE_NAME = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;
const KNOWN_KEYS = new Set(['name', 'description', 'model', 'tools', 'agents']);

function unquote(value: string): string {
  const trimmed = value.trim();
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseListValue(value: string): string[] {
  const trimmed = value.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    return trimmed.slice(1, -1).split(',').map(unquote).filter(Boolean);
  }
  return [unquote(trimmed)];
}

export function parseAgentDocument(text: string): ParsedAgent {
  if (!text.startsWith('---')) throw new Error('El archivo no comienza con frontmatter YAML.');
  const end = text.indexOf('\n---', 3);
  if (end < 0) throw new Error('Frontmatter YAML sin cierre (---).');
  const header = text.slice(3, end).replace(/^\r?\n/, '');
  const body = text.slice(end + 4).replace(/^\r?\n/, '');
  const values: Record<string, string | string[]> = {};
  let currentList: string | undefined;
  let currentListIndent: number | undefined;
  let agentsExplicitlyEmpty = false;
  for (const rawLine of header.split(/\r?\n/)) {
    const line = rawLine.replace(/\r$/, '');
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    const listItem = line.match(/^([ ]*)-\s*(.+?)\s*$/);
    if (listItem && currentList) {
      const indent = listItem[1].length;
      if (currentListIndent !== undefined && indent !== currentListIndent) {
        throw new Error(`La lista YAML '${currentList}' tiene indentacion inconsistente.`);
      }
      currentListIndent = indent;
      const existing = values[currentList];
      values[currentList] = [...(Array.isArray(existing) ? existing : []), unquote(listItem[2])];
      if (currentList === 'agents') agentsExplicitlyEmpty = false;
      continue;
    }
    const match = line.match(/^([A-Za-z][A-Za-z0-9_-]*):\s*(.*)$/);
    if (!match) throw new Error(`Línea YAML no soportada: ${line}`);
    const [, key, raw] = match;
    currentList = undefined;
    if (key === 'tools' || key === 'agents') {
      values[key] = parseListValue(raw);
      if (key === 'agents') agentsExplicitlyEmpty = /^\[\s*\]$/.test(raw.trim());
      currentList = raw.trim() ? undefined : key;
      currentListIndent = undefined;
    } else {
      values[key] = unquote(raw);
    }
  }
  return {
    frontmatter: {
      name: typeof values.name === 'string' ? values.name : '',
      description: typeof values.description === 'string' ? values.description : '',
      model: typeof values.model === 'string' ? values.model : undefined,
      tools: Array.isArray(values.tools) ? values.tools : [],
      agents: Array.isArray(values.agents)
        ? values.agents.length > 0 || agentsExplicitlyEmpty ? values.agents : ['*']
        : ['*'],
    },
    body,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function normalizeAgentSavePayload(payload: unknown): AgentSavePayloadResult {
  const errors: string[] = [];
  if (!isRecord(payload)) {
    return { valid: false, errors: ['El mensaje de guardado debe ser un objeto.'] };
  }
  const rawAgent = payload.agent;
  if (!isRecord(rawAgent)) errors.push('El campo agent debe ser un objeto.');
  if (typeof payload.body !== 'string') errors.push('El campo body debe ser texto.');
  if (!isRecord(rawAgent)) return { valid: false, errors };

  for (const field of ['name', 'description', 'model'] as const) {
    if (typeof rawAgent[field] !== 'string') errors.push(`El campo agent.${field} debe ser texto.`);
  }
  for (const field of ['tools', 'agents'] as const) {
    const value = rawAgent[field];
    if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
      errors.push(`El campo agent.${field} debe ser una lista de textos.`);
    }
  }
  if (errors.length) return { valid: false, errors };

  return {
    valid: true,
    value: {
      agent: {
        name: rawAgent.name as string,
        description: rawAgent.description as string,
        model: rawAgent.model as string,
        tools: rawAgent.tools as string[],
        agents: rawAgent.agents as string[],
      },
      body: payload.body as string,
    },
  };
}

export function validateAgent(agent: AgentFrontmatter, filename?: string, knownNames: Set<string> = new Set()): AgentValidation {
  const errors: string[] = [];
  if (!agent.name.trim()) errors.push('name no puede estar vacío.');
  if (!agent.description.trim()) errors.push('description no puede estar vacío.');
  if (!agent.name.match(SAFE_NAME)) errors.push('name solo puede contener letras, números, guion y guion bajo.');
  if (filename && filename !== `${agent.name}.agent.md`) errors.push(`El nombre no coincide con el archivo ${filename}.`);
  if (!agent.agents.includes('*') && !agent.agents.every((name) => knownNames.has(name) || name === agent.name)) {
    const missing = agent.agents.filter((name) => !knownNames.has(name) && name !== agent.name);
    errors.push(`Referencias de agents inexistentes: ${missing.join(', ')}.`);
  }
  return { valid: errors.length === 0, errors };
}

export function serializeAgentDocument(agent: AgentFrontmatter, body: string): string {
  const scalar = (value: string): string => JSON.stringify(value);
  const lines = [
    '---',
    `name: ${scalar(agent.name)}`,
    `description: ${scalar(agent.description)}`,
  ];
  if (agent.model?.trim()) lines.push(`model: ${scalar(agent.model.trim())}`);
  lines.push('tools:');
  for (const tool of agent.tools) lines.push(`  - ${scalar(tool)}`);
  if (agent.agents.length === 0) {
    lines.push('agents: []');
  } else {
    lines.push('agents:');
    for (const delegated of agent.agents) lines.push(`  - ${scalar(delegated)}`);
  }
  lines.push('---', '');
  return `${lines.join('\n')}${body}`;
}

export function knownFrontmatterKeys(): ReadonlySet<string> {
  return KNOWN_KEYS;
}
