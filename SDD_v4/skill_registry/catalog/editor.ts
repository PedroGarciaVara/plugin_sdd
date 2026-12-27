import type { Pool } from "pg";

export type EditorialChange =
  | { action: "publish"; versionId: string }
  | { action: "withdraw"; skillId: string }
  | { action: "restore"; revision: number }
  | { action: "revoke"; versionId: string };

export async function reviseCatalog(pool: Pool, change: EditorialChange, reviewer: string, reason: string): Promise<number> {
  if (!reviewer.trim() || !reason.trim()) throw new Error("Indica la persona revisora y el motivo.");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL search_path = skill_registry, pg_catalog");
    await client.query("SELECT pg_advisory_xact_lock(868442019)");
    const current = (await client.query<{ id: number | null }>("SELECT max(id) AS id FROM catalog_revision")).rows[0]!.id;
    const source = change.action === "restore" ? change.revision : current;
    if (change.action === "restore" && !(await client.query("SELECT 1 FROM catalog_revision WHERE id=$1", [source])).rowCount)
      throw new Error("Revisión desconocida.");
    let skillId: string | null = change.action === "withdraw" ? change.skillId : null;
    if (change.action === "publish" || change.action === "revoke") {
      const row = (await client.query<{skill_id: string}>("SELECT skill_id FROM skill_version WHERE id=$1", [change.versionId])).rows[0];
      if (!row) throw new Error("Versión desconocida.");
      if (change.action === "publish") skillId = row.skill_id;
      else await client.query("INSERT INTO revocation(version_id,reviewer,reason) VALUES($1,$2,$3)", [change.versionId,reviewer,reason]);
    }
    const revision = (await client.query<{id: number}>(
      "INSERT INTO catalog_revision(id,reviewer,reason) VALUES(coalesce($1::int,0)+1,$2,$3) RETURNING id",
      [current, reviewer, reason],
    )).rows[0]!.id;
    await client.query(`
      WITH RECURSIVE blocked(id) AS (
        SELECT version_id FROM revocation
        UNION
        SELECT r.version_id FROM version_relation r JOIN blocked b ON b.id=r.target_id WHERE r.kind='requires'
      )
      INSERT INTO publication SELECT $1,p.skill_id,p.version_id,p.body_digest
      FROM publication p WHERE p.revision_id=$2 AND p.skill_id IS DISTINCT FROM $3
      AND NOT EXISTS (SELECT FROM blocked WHERE id=p.version_id)
    `, [revision, source, skillId]);
    if (change.action === "publish") {
      await client.query(`
        INSERT INTO publication
        SELECT $1,skill_id,id,encode(sha256(convert_to(body,'UTF8')),'hex')
        FROM skill_version WHERE id=$2
      `, [revision,change.versionId]);
    }
    const invalid = await client.query(`
      WITH RECURSIVE selected AS (SELECT version_id FROM publication WHERE revision_id=$1),
      deps AS (
        SELECT version_id AS root,target_id FROM version_relation
        WHERE kind='requires' AND version_id IN (SELECT version_id FROM selected)
        UNION
        SELECT d.root,r.target_id FROM deps d JOIN version_relation r ON r.version_id=d.target_id
        WHERE r.kind='requires'
      ), closure AS (
        SELECT root,target_id AS member FROM deps
        UNION SELECT version_id,version_id FROM selected
      )
      SELECT 1 FROM deps
      WHERE root=target_id OR target_id NOT IN (SELECT version_id FROM selected)
      UNION ALL
      SELECT 1 FROM deps d
      JOIN skill_version parent ON parent.id=d.root
      JOIN skill owner ON owner.id=parent.skill_id
      JOIN skill_version child ON child.id=d.target_id
      JOIN skill child_owner ON child_owner.id=child.skill_id
      WHERE (child_owner.project_id IS NOT NULL AND child_owner.project_id IS DISTINCT FROM owner.project_id)
         OR EXISTS (
           SELECT phase,node,domain FROM version_scope WHERE version_id=d.root
           EXCEPT
           SELECT phase,node,domain FROM version_scope WHERE version_id=d.target_id
         )
      UNION ALL
      SELECT 1 FROM closure a
      JOIN version_relation r ON r.version_id=a.member AND r.kind='conflicts'
      JOIN closure b ON b.root=a.root AND b.member=r.target_id
      LIMIT 1
    `, [revision]);
    if (invalid.rowCount) throw new Error("La revisión contiene una dependencia ausente, cíclica o incompatible.");
    await client.query("COMMIT");
    return revision;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
