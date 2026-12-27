import { createHash } from "node:crypto";
import type { Pool } from "pg";
import type {
  SkillDocumentSelection,
  SkillNode,
  SkillScope,
} from "../ports.js";

export async function readPinnedDocuments(
  pool: Pool,
  scope: SkillScope,
  node: SkillNode,
  selection: SkillDocumentSelection,
): Promise<{ id: string; digest: string; body: string }[]> {
  const ids = selection.versions.map(v => v.id);
  if (!Number.isSafeInteger(selection.revision) || selection.revision < 1 ||
      ids.length > 3 || new Set(ids).size !== ids.length ||
      selection.versions.some(v => !/^[0-9a-f]{64}$/.test(v.digest))) {
    throw new Error("Selección fijada inválida.");
  }
  if (!ids.length) return [];

  // A single statement reads the visibility, revocation and content from one snapshot.
  const { rows } = await pool.query<{ id: string; digest: string; body: string; revoked: boolean; invalid: boolean }>(`
    WITH RECURSIVE selected AS (
      SELECT p.version_id, p.body_digest
      FROM skill_registry.publication p
      JOIN skill_registry.skill s ON s.id=p.skill_id
      WHERE p.revision_id=$1 AND p.version_id=ANY($5::uuid[])
        AND (s.project_id IS NULL OR s.project_id=$2)
        AND EXISTS (
          SELECT FROM skill_registry.version_scope vs WHERE vs.version_id=p.version_id
          AND vs.phase=$3 AND vs.node=$4 AND vs.domain=ANY($6::text[])
        )
    ), deps AS (
      SELECT version_id AS root,target_id FROM skill_registry.version_relation
      WHERE kind='requires' AND version_id IN (SELECT version_id FROM selected)
      UNION
      SELECT d.root,r.target_id FROM deps d JOIN skill_registry.version_relation r
        ON r.version_id=d.target_id AND r.kind='requires'
    ), verdict AS (
      SELECT
        EXISTS(SELECT FROM skill_registry.revocation r JOIN selected s ON s.version_id=r.version_id) AS revoked,
        (EXISTS(SELECT FROM deps WHERE root=target_id OR target_id NOT IN (SELECT version_id FROM selected))
         OR EXISTS(SELECT FROM skill_registry.version_relation
           WHERE kind='conflicts' AND version_id IN (SELECT version_id FROM selected)
             AND target_id IN (SELECT version_id FROM selected))) AS invalid
    )
    SELECT s.version_id AS id,s.body_digest AS digest,
      CASE WHEN NOT verdict.revoked AND NOT verdict.invalid
        AND (SELECT count(*) FROM selected)=cardinality($5::uuid[]) THEN v.body END AS body,
      verdict.revoked,verdict.invalid
    FROM selected s JOIN skill_registry.skill_version v ON v.id=s.version_id CROSS JOIN verdict
    ORDER BY s.version_id
  `, [selection.revision,scope.projectId,scope.phase,node,ids,selection.domains]);
  if (rows.some(row => row.revoked)) throw new Error("La selección contiene una versión revocada.");
  if (rows.length !== ids.length || rows.some(row => row.invalid)) {
    throw new Error("El lote fijado quedó fuera del ámbito o contiene relaciones inválidas.");
  }
  const expected = new Map(selection.versions.map(v => [v.id,v.digest]));
  return rows.map(({id,digest,body}) => {
    if (expected.get(id) !== digest || createHash("sha256").update(body,"utf8").digest("hex") !== digest) {
      throw new Error("El contenido de la versión no coincide con su digest.");
    }
    return {id,digest,body};
  });
}
