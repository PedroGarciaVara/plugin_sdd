import { join } from "node:path";
import { Pool } from "pg";
import type {
  SkillOutcomeRecord,
  SkillOutcomeRecorder,
} from "../ports.js";
import { LocalOutcomeQueue } from "./outcome-queue.js";
import { postgresOutcomeSender } from "./outcome-sender.js";

export function configureOutcomes(
  env: NodeJS.ProcessEnv,
  dataRoot: string,
): SkillOutcomeRecorder | undefined {
  const url = env.SDD_SKILL_EVIDENCE_DATABASE_URL;
  delete env.SDD_SKILL_EVIDENCE_DATABASE_URL;
  if (!url) return;
  let parsed: URL;
  try { parsed = new URL(url); } catch { return; }
  if (!["postgres:", "postgresql:"].includes(parsed.protocol) || parsed.hostname !== "127.0.0.1" ||
      parsed.search || parsed.hash) return;
  const pool = new Pool({ connectionString:url, connectionTimeoutMillis:1000, statement_timeout:1500, max:1 });
  pool.on("error", () => console.warn("skill_registry: conexión de evidencias interrumpida."));
  const configuredDays = Number(env.SDD_SKILL_EVIDENCE_RETENTION_DAYS ?? 30);
  const days = Number.isSafeInteger(configuredDays) && configuredDays > 0 && configuredDays <= 365 ? configuredDays : 30;
  const queue = new LocalOutcomeQueue(join(dataRoot,"registry-outcomes.sqlite"),days);
  const sender = postgresOutcomeSender(pool);
  let sending: Promise<unknown> | undefined;
  const flush = () => {
    sending ??= queue.flush(async event => { await sender(event); },10).then(() => queue.prune())
      .catch(() => console.warn("skill_registry: cola de evidencias no disponible."))
      .finally(() => { sending = undefined; });
  };
  const timer = setInterval(flush, 30_000);
  timer.unref();
  flush();
  return {
    record(input: SkillOutcomeRecord) {
      const decision = input.skillDecision;
      if (!decision || !input.finishedAt) return;
      queue.enqueue({
        eventId: `session:${input.id}`, projectId: input.projectId, revision: decision.revision,
        sessionId:input.id, decisionId:input.id, status:decision.status,
        result: input.status === "completed" ? "NOT_RUN" : "BLOCKED",
        simulated: true, delivery: "simulated", used: false,
        versionIds: decision.versions.map(v => v.id), evidenceRefs: [],
        occurredAt: input.finishedAt,
      });
      flush();
    },
    async close() {
      clearInterval(timer);
      await sending;
      queue.close();
      await pool.end();
    },
  };
}
