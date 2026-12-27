import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type {
  EnqueueResult,
  OutcomeEvent,
  OutcomeSender,
} from "../ports.js";

export type { EnqueueResult, OutcomeEvent, OutcomeSender } from "../ports.js";

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export class LocalOutcomeQueue {
  readonly database: DatabaseSync;
  constructor(filePath: string, private readonly retentionDays = 30, private readonly retryBaseMs = 1000) {
    mkdirSync(dirname(filePath), { recursive: true });
    this.database = new DatabaseSync(filePath);
    this.database.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS outcome_queue (
        event_id TEXT PRIMARY KEY, payload TEXT NOT NULL, payload_hash TEXT NOT NULL,
        state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','sent')),
        attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at TEXT NOT NULL DEFAULT '', last_error TEXT, created_at TEXT NOT NULL,
        sent_at TEXT
      ); CREATE INDEX IF NOT EXISTS outcome_queue_pending ON outcome_queue(state, created_at);`);
  }

  enqueue(event: OutcomeEvent): EnqueueResult {
    if (!event.eventId.trim() || !event.projectId.trim()) throw new Error("eventId and projectId are required");
    const payload = canonical(event);
    const hash = createHash("sha256").update(payload).digest("hex");
    const now = new Date().toISOString();
    const inserted = this.database.prepare("INSERT INTO outcome_queue(event_id,payload,payload_hash,created_at,next_attempt_at) VALUES(?,?,?,?,?) ON CONFLICT(event_id) DO NOTHING")
      .run(event.eventId, payload, hash, now, now);
    if (Number(inserted.changes)) return { eventId: event.eventId, status: "queued" };
    const existing = this.database.prepare("SELECT payload_hash FROM outcome_queue WHERE event_id=?").get(event.eventId) as {payload_hash:string}|undefined;
    return { eventId: event.eventId, status: existing?.payload_hash === hash ? "duplicate" : "conflict" };
  }

  async flush(send: OutcomeSender, limit = 100): Promise<{ sent: number; failed: number }> {
    const rows = this.database.prepare("SELECT event_id,payload,attempts FROM outcome_queue WHERE state='pending' AND next_attempt_at <= ? ORDER BY created_at,event_id LIMIT ?").all(new Date().toISOString(), Math.max(0, Math.floor(limit))) as Array<{event_id:string;payload:string;attempts:number}>;
    let sent = 0, failed = 0;
    for (const row of rows) {
      try {
        await send(JSON.parse(row.payload) as OutcomeEvent);
        this.database.prepare("UPDATE outcome_queue SET state='sent',sent_at=?,attempts=attempts+1,last_error=NULL WHERE event_id=?")
          .run(new Date().toISOString(), row.event_id); sent++;
      } catch {
        const delay = Math.min(3600_000, this.retryBaseMs * (2 ** Math.min(row.attempts, 12)));
        this.database.prepare("UPDATE outcome_queue SET attempts=attempts+1,next_attempt_at=?,last_error='delivery_failed' WHERE event_id=?")
          .run(new Date(Date.now() + delay).toISOString(), row.event_id); failed++;
      }
    }
    return { sent, failed };
  }

  prune(now = new Date()): number {
    const cutoff = new Date(now.getTime() - this.retentionDays * 86400000).toISOString();
    return Number(this.database.prepare("DELETE FROM outcome_queue WHERE state='sent' AND sent_at < ?").run(cutoff).changes);
  }
  close(): void { this.database.close(); }
}
