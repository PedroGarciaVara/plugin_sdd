import type { Pool } from "pg";

type Scope = { phase: string; node: string; domain: string };
type TokenCount = { tokenizer: string; tokens: number };
type Snapshot = { markdown: string; scope: Scope[]; capabilities: string[]; tokenCounts: TokenCount[] };
type Changed<T> = { before: T; after: T };

export type SkillComparison = Partial<{
  markdown: Changed<string>;
  scope: Changed<Scope[]>;
  capabilities: Changed<string[]>;
  tokenCounts: Changed<TokenCount[]>;
}>;

export async function compareSkills(pool: Pool, beforeId: string, afterId: string): Promise<SkillComparison> {
  const ids = [beforeId, afterId];
  const versions = await pool.query<{ id: string; markdown: string }>(
    "SELECT id, markdown FROM skill_registry.skill_version WHERE id = ANY($1::uuid[])", [ids],
  );
  const byId = new Map(versions.rows.map(row => [row.id, row]));
  if (!byId.has(beforeId) || !byId.has(afterId)) throw new Error("Versión desconocida.");

  const [scopeRows, capabilityRows, tokenRows] = await Promise.all([
    pool.query<{ version_id: string; phase: string; node: string; domain: string }>(
      "SELECT version_id, phase, node, domain FROM skill_registry.version_scope WHERE version_id = ANY($1::uuid[]) ORDER BY phase,node,domain", [ids]),
    pool.query<{ version_id: string; capability: string }>(
      "SELECT version_id, capability FROM skill_registry.version_capability WHERE version_id = ANY($1::uuid[]) ORDER BY capability", [ids]),
    pool.query<{ version_id: string; tokenizer: string; tokens: number }>(
      "SELECT version_id, tokenizer, tokens FROM skill_registry.token_count WHERE version_id = ANY($1::uuid[]) ORDER BY tokenizer", [ids]),
  ]);
  const snapshot = (id: string): Snapshot => ({
    markdown: byId.get(id)!.markdown,
    scope: scopeRows.rows.filter(row => row.version_id === id).map(({phase,node,domain}) => ({phase,node,domain})),
    capabilities: capabilityRows.rows.filter(row => row.version_id === id).map(row => row.capability),
    tokenCounts: tokenRows.rows.filter(row => row.version_id === id).map(({tokenizer,tokens}) => ({tokenizer,tokens})),
  });
  const before = snapshot(beforeId), after = snapshot(afterId);
  const result: SkillComparison = {};
  for (const field of ["markdown", "scope", "capabilities", "tokenCounts"] as const) {
    if (JSON.stringify(before[field]) !== JSON.stringify(after[field])) {
      (result as Record<string, unknown>)[field] = { before: before[field], after: after[field] };
    }
  }
  return result;
}
