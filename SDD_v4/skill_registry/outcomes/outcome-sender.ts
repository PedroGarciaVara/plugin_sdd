import { createHash } from "node:crypto";
import type { Pool } from "pg";
import type { OutcomeEvent } from "../ports.js";

export function postgresOutcomeSender(pool: Pool) {
  return async (event: OutcomeEvent): Promise<{ status: 200 | 201; receipt: string }> => {
    const { eventId, sessionId, decisionId, status, projectId, revision, result, simulated, delivery, used, versionIds, evidenceRefs, occurredAt } = event;
    if ([eventId,projectId,...(sessionId ? [sessionId] : []),...(decisionId ? [decisionId] : []),...versionIds,...evidenceRefs].some(id => !/^[\w:.-]{1,128}$/.test(id)) ||
        evidenceRefs.length > 32 || versionIds.length > 3 || new Set(versionIds).size !== versionIds.length ||
        !Number.isFinite(Date.parse(occurredAt)) || (simulated && used)) throw new Error("Evento inválido.");
    const payload = JSON.stringify({eventId,sessionId,decisionId,status,projectId,revision,result,simulated,delivery,used,versionIds,evidenceRefs,occurredAt});
    const digest = createHash("sha256").update(payload).digest("hex");
    const insert = await pool.query(`
      INSERT INTO skill_registry.outcome_event
        (event_id,project_id,revision,result,simulated,delivery,used,version_ids,evidence_refs,payload,payload_hash)
      SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11
      WHERE NOT EXISTS (
        SELECT FROM unnest($8::uuid[]) as v(id) WHERE NOT EXISTS (
          SELECT FROM skill_registry.publication p JOIN skill_registry.skill s ON s.id=p.skill_id
          WHERE p.revision_id=$3 AND p.version_id=v.id AND (s.project_id IS NULL OR s.project_id=$2)
        )
      )
      ON CONFLICT(event_id) DO NOTHING
    `,[eventId,projectId,revision,result,simulated,delivery,used,versionIds,evidenceRefs,payload,digest]);
    const receipt = `registry:${digest}`;
    if (insert.rowCount) return {status:201,receipt};
    const existing = await pool.query("SELECT payload_hash FROM skill_registry.outcome_event WHERE event_id=$1",[eventId]);
    if (existing.rows[0]?.payload_hash !== digest) throw new Error("Evento fuera de ámbito o contradictorio.");
    return {status:200,receipt};
  };
}
