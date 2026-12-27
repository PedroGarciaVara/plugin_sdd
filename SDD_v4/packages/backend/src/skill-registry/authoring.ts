import { createHash } from "node:crypto";
import type { Pool } from "pg";
import { parseSkillDocument } from "./skill-document.js";

type ImportOptions = {
  projectId?: string;
  version: string;
  author: string;
  origin: string;
  license: string;
  whenToUse: string;
  whenToAvoid: string;
  scope: { phase: string; node: string; domain: string }[];
  capabilities: string[];
  relations?: { targetId: string; kind: "requires" | "conflicts" | "equivalent" }[];
  cost: { tokenizer: string; tokens: number };
};

export async function importSkill(pool: Pool, markdown: string, input: ImportOptions) {
  const { slug, description, body } = parseSkillDocument(markdown);
  const { version, author, origin, license, whenToUse, whenToAvoid, cost } = input;
  const project = input.projectId ?? null;
  if (!/^\d+\.\d+\.\d+$/.test(version) ||
      ![author, origin, license, whenToUse, whenToAvoid, cost?.tokenizer].every(
        value => typeof value === "string" && value.trim().length > 0) ||
      (project !== null && (typeof project !== "string" || !project.trim())) ||
      !Number.isSafeInteger(cost.tokens) || cost.tokens < 0 ||
      !Array.isArray(input.scope) || !input.scope.length ||
      !Array.isArray(input.capabilities) || !input.capabilities.length) {
    throw new Error("Metadatos de autoría incompletos o inválidos.");
  }
  const scope = [...new Set(input.scope.map(({phase, node, domain}) => JSON.stringify([phase,node,domain])))].sort();
  const caps = [...new Set(input.capabilities)].sort();
  const relations = [...new Set((input.relations ?? []).map(({targetId, kind}) => JSON.stringify([targetId,kind])))].sort();
  const fingerprint = createHash("sha256").update(JSON.stringify([
    markdown, project, version, author, origin, license, whenToUse, whenToAvoid,
    scope, caps, cost.tokenizer, cost.tokens, ...(relations.length ? [relations] : []),
  ])).digest("hex");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL search_path = skill_registry, pg_catalog");
    await client.query("SELECT pg_advisory_xact_lock(868442019)");
    let skillId = (await client.query<{id:string}>(
      "SELECT id FROM skill WHERE slug=$1 AND project_id IS NOT DISTINCT FROM $2", [slug,project],
    )).rows[0]?.id;
    if (!skillId) {
      skillId = (await client.query<{id:string}>(
        "INSERT INTO skill(slug,project_id,owner_name) VALUES($1,$2,$3) RETURNING id", [slug,project,author],
      )).rows[0]!.id;
    }
    const previous = (await client.query<{id:string; fingerprint:string|null}>(
      "SELECT id,metadata->>'importFingerprint' AS fingerprint FROM skill_version WHERE skill_id=$1 AND version=$2",
      [skillId,version],
    )).rows[0];
    if (previous) {
      if (previous.fingerprint !== fingerprint) throw new Error("La versión ya existe con contenido o metadatos distintos.");
      await client.query("COMMIT");
      return { id: previous.id, created: false };
    }
    const id = (await client.query<{id:string}>(`
      INSERT INTO skill_version(skill_id,version,title,description,when_to_use,when_to_avoid,
        markdown,body,origin,license,author,metadata)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,jsonb_build_object('importFingerprint',$12::text)) RETURNING id
    `,[skillId,version,slug,description,whenToUse,whenToAvoid,markdown,body,origin,license,author,fingerprint])).rows[0]!.id;
    for (const tuple of scope) await client.query("INSERT INTO version_scope VALUES($1,$2,$3,$4)",[id,...JSON.parse(tuple)]);
    for (const capability of caps) await client.query("INSERT INTO version_capability VALUES($1,$2)",[id,capability]);
    for (const relation of relations) await client.query(
      "INSERT INTO version_relation (version_id,target_id,kind) VALUES($1,$2,$3)", [id,...JSON.parse(relation)],
    );
    await client.query("INSERT INTO token_count VALUES($1,$2,$3)",[id,cost.tokenizer,cost.tokens]);
    await client.query("COMMIT");
    return { id, created: true };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function exportSkill(pool: Pool, id: string): Promise<string> {
  const row = (await pool.query<{markdown:string}>(
    "SELECT markdown FROM skill_registry.skill_version WHERE id=$1", [id],
  )).rows[0];
  if (!row) throw new Error("Versión desconocida.");
  return row.markdown;
}
