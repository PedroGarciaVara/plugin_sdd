import { createHash } from 'node:crypto';

export interface RegistrySource {
  id: string;
  kind: 'node-rest' | 'dataiku';
  url: string;
  scope: string;
  required?: boolean;
}

export interface RegistrySkill {
  id: string;
  name: string;
  description: string;
  scope: string;
  sourceId: string;
  status: string;
  version: string;
  sha256: string;
  tags: string[];
}

export interface RegistryDiscovery {
  skills: RegistrySkill[];
  warnings: string[];
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function text(value: unknown): string { return typeof value === 'string' ? value.trim() : ''; }

export function normalizeRegistrySkill(source: RegistrySource, value: unknown): RegistrySkill {
  const entry = record(value);
  const localId = text(entry?.skill_id);
  if (!localId || !/^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/.test(localId)) {
    throw new Error(`Skill registry ${source.id}: skill_id inválido.`);
  }
  return {
    id: `${source.id}/${localId}`,
    name: text(entry?.name) || localId,
    description: text(entry?.description),
    scope: source.scope,
    sourceId: source.id,
    status: text(entry?.status) || 'unknown',
    version: text(entry?.taxonomy_version) || 'unversioned',
    sha256: createHash('sha256').update(JSON.stringify(entry)).digest('hex'),
    tags: Array.isArray(entry?.tags) ? entry.tags.filter((tag): tag is string => typeof tag === 'string') : [],
  };
}

export async function discoverRegistrySources(
  sources: readonly RegistrySource[],
  fetcher: typeof fetch = fetch,
): Promise<RegistryDiscovery> {
  const skills: RegistrySkill[] = [];
  const warnings: string[] = [];
  const seen = new Set<string>();
  for (const source of sources) {
    try {
      if (!/^[a-z0-9][a-z0-9.-]*$/.test(source.id) || !source.scope.trim()
        || !['node-rest', 'dataiku'].includes(source.kind)) throw new Error('declaración inválida');
      const base = new URL(source.url);
      if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password) throw new Error('URL inválida');
      const endpoint = source.kind === 'node-rest' ? new URL('v1/skills', `${base.href.replace(/\/$/, '')}/`) : base;
      const response = await fetcher(endpoint, {
        method: source.kind === 'dataiku' ? 'POST' : 'GET',
        headers: source.kind === 'dataiku' ? { 'content-type': 'application/json' } : undefined,
        body: source.kind === 'dataiku' ? JSON.stringify({ action: 'list_skills' }) : undefined,
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body: unknown = await response.json();
      const payload = record(body);
      const data = source.kind === 'dataiku' ? record(payload?.data) : payload;
      if (source.kind === 'dataiku' && payload?.ok !== true) throw new Error('respuesta Dataiku fallida');
      if (!Array.isArray(data?.skills)) throw new Error('respuesta sin lista de skills');
      const batch: RegistrySkill[] = [];
      const batchIds = new Set<string>();
      for (const item of data.skills) {
        const skill = normalizeRegistrySkill(source, item);
        if (seen.has(skill.id) || batchIds.has(skill.id)) throw new Error(`ID duplicado: ${skill.id}`);
        batchIds.add(skill.id);
        batch.push(skill);
      }
      for (const skill of batch) {
        seen.add(skill.id);
        skills.push(skill);
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      if (source.required) throw new Error(`Skill registry obligatorio ${source.id}: ${reason}`);
      warnings.push(`${source.id}: ${reason}`);
    }
  }
  return { skills, warnings };
}

export function searchRegistrySnapshot(skills: readonly RegistrySkill[], query: string, limit = 5): RegistrySkill[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return [];
  return skills.filter((skill) => skill.status === 'active' &&
    [skill.id, skill.name, skill.description, skill.scope, ...skill.tags]
      .some((value) => value.toLocaleLowerCase().includes(needle))).slice(0, Math.min(Math.max(limit, 1), 10));
}
