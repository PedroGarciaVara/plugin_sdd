import { Pool } from "pg";
import type { Candidate, Catalog, DiscoveryNeed, Operation, SkillScope } from "../ports.js";

// One statement gives discovery a consistent snapshot. Never fetch the body.
// Exclude candidates whose transitive dependencies are outside the visible scope.
const discovery = `
WITH RECURSIVE current_revision AS (
  SELECT max(id) AS revision FROM skill_registry.catalog_revision WHERE $6::integer IS NULL OR id=$6
), needs AS (
  SELECT * FROM jsonb_to_recordset($4::jsonb) AS n(domain text, capability text, terms text[])
), eligible AS (
  SELECT p.version_id AS id, p.body_digest AS digest, tc.tokens,
    v.title,v.description,v.when_to_use AS "whenToUse",v.when_to_avoid AS "whenToAvoid",
    array_agg(DISTINCT vs.domain) AS domains,
    coalesce(array_agg(DISTINCT n.capability) FILTER (WHERE n.capability IS NOT NULL), '{}') AS covers
  FROM skill_registry.publication p
  JOIN current_revision cr ON cr.revision = p.revision_id
  JOIN skill_registry.skill s ON s.id = p.skill_id
  JOIN skill_registry.skill_version v ON v.id=p.version_id
  JOIN skill_registry.version_scope vs ON vs.version_id = p.version_id
  JOIN skill_registry.version_capability vc ON vc.version_id = p.version_id
  LEFT JOIN needs n ON n.domain = vs.domain AND n.capability = vc.capability
  LEFT JOIN skill_registry.token_count tc ON tc.version_id = p.version_id AND tc.tokenizer = $5
  WHERE (s.project_id IS NULL OR s.project_id = $1)
    AND vs.phase = $2 AND vs.node = $3 AND vs.domain IN (SELECT domain FROM needs)
    AND NOT EXISTS (SELECT FROM skill_registry.revocation r WHERE r.version_id = p.version_id)
  GROUP BY p.version_id, p.body_digest, tc.tokens,v.title,v.description,v.when_to_use,v.when_to_avoid
), blocked AS (
  SELECT e.id FROM eligible e JOIN skill_registry.version_relation r
    ON r.version_id=e.id AND r.kind='requires'
  WHERE NOT EXISTS (SELECT FROM eligible target WHERE target.id=r.target_id)
  UNION
  SELECT e.id FROM blocked b JOIN skill_registry.version_relation r
    ON r.target_id=b.id AND r.kind='requires'
  JOIN eligible e ON e.id=r.version_id
), suggestions AS (
  SELECT DISTINCT hit.id FROM needs n CROSS JOIN LATERAL (
    SELECT e.id FROM eligible e
    JOIN skill_registry.skill_version v ON v.id=e.id
    WHERE cardinality(e.covers)=0 AND e.id NOT IN (SELECT id FROM blocked)
      AND EXISTS (SELECT FROM skill_registry.version_scope vs WHERE vs.version_id=e.id
        AND vs.domain=n.domain AND vs.phase=$2 AND vs.node=$3)
      AND EXISTS (SELECT FROM unnest(n.terms) term
        WHERE strpos(lower(v.title || ' ' || v.description),lower(term)) > 0)
    ORDER BY e.id LIMIT 10
  ) hit
), relevant AS (
  -- The skill agent needs the whole bounded stage/node pool, including skills
  -- whose metadata wording differs from this task's inferred capability terms.
  SELECT id FROM eligible WHERE id NOT IN (SELECT id FROM blocked)
  UNION
  SELECT e.id FROM relevant parent
  JOIN skill_registry.version_relation r ON r.version_id = parent.id AND r.kind = 'requires'
  JOIN eligible e ON e.id = r.target_id
)
SELECT cr.revision, e.id, e.digest, e.tokens, e.covers,e.title,e.description,e."whenToUse",e."whenToAvoid",e.domains,
  CASE WHEN cardinality(e.covers)>0 THEN 'exact'
       WHEN e.id IN (SELECT id FROM suggestions)
         AND NOT EXISTS (SELECT FROM skill_registry.version_relation r
           JOIN relevant parent ON parent.id=r.version_id WHERE r.kind='requires' AND r.target_id=e.id)
       THEN 'text'
       WHEN e.id IN (SELECT r.target_id FROM relevant parent
         JOIN skill_registry.version_relation r ON r.version_id=parent.id AND r.kind='requires') THEN 'dependency'
       ELSE 'text' END AS match,
  ARRAY(SELECT child.id::text FROM skill_registry.version_relation r
        JOIN relevant child ON child.id = r.target_id
        WHERE r.version_id = e.id AND r.kind = 'requires') AS requires,
  ARRAY(SELECT r.target_id::text FROM skill_registry.version_relation r
        JOIN relevant child ON child.id = r.target_id
        WHERE r.version_id = e.id AND r.kind = 'conflicts') AS conflicts
FROM current_revision cr LEFT JOIN eligible e ON e.id IN (SELECT id FROM relevant)
ORDER BY CASE WHEN cardinality(e.covers)>0 THEN 0 WHEN e.id IN (SELECT id FROM suggestions) THEN 1 ELSE 2 END,
  e.id LIMIT 40`;

function normalizeSkillDomain(domain: string): string {
  const name = domain.trim().toLowerCase();
  return /^(power\s*bi|dax)$/.test(name) ? "powerbi" : name;
}

export class PostgresCatalog implements Catalog {
  constructor(private readonly pool: Pool) {}

  async candidates(scope: SkillScope, node: Operation["node"], needs: DiscoveryNeed[], tokenizer: string, revision?: number) {
    const normalized = needs.map(({domain, capability, terms}) => ({
      domain: normalizeSkillDomain(domain), capability,
      terms: (terms ?? []).map(term => term.trim()).filter(term => term.length >= 2 && term.length <= 64).slice(0, 5),
    }));
    const { rows } = await this.pool.query<Candidate & { revision: number | null }>(discovery, [
      scope.projectId,
      scope.phase,
      node,
      JSON.stringify(normalized),
      tokenizer,
      revision ?? null,
    ]);
    return { revision: rows[0]?.revision ?? null, items: rows.filter((row) => row.id !== null) };
  }
}

