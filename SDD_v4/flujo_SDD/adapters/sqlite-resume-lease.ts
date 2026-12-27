import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { ResumeLeaseClaim, ResumeLeasePort } from "../ports/resume-lease.js";

/** Durable, idempotent lease for authenticated workflow resume events. */
export class SqliteResumeLease implements ResumeLeasePort {
  constructor(private readonly database: DatabaseSync, private readonly leaseMs = 60_000, private readonly clock = Date.now) {
    if (!Number.isSafeInteger(leaseMs) || leaseMs < 1) throw new Error("leaseMs must be a positive integer");
    database.exec(`CREATE TABLE IF NOT EXISTS resume_event_lease (
      event_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      state TEXT NOT NULL CHECK(state IN ('pending','claimed','completed')),
      lease_token TEXT,
      lease_expires_at TEXT,
      claim_count INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );`);
  }

  claim(eventId: string, projectId: string, threadId: string): ResumeLeaseClaim {
    if (![eventId, projectId, threadId].every(value => typeof value === "string" && value.trim().length > 0))
      throw new Error("eventId, projectId and threadId are required");
    const now = new Date(this.clock());
    const nowText = now.toISOString();
    const expiresAt = new Date(now.getTime() + this.leaseMs).toISOString();
    const token = randomUUID();
    this.database.prepare(`INSERT INTO resume_event_lease(event_id,project_id,thread_id,state,updated_at)
      VALUES(?,?,?,'pending',?) ON CONFLICT(event_id) DO NOTHING`).run(eventId, projectId, threadId, nowText);
    const row = this.database.prepare(`SELECT project_id,thread_id,state,lease_expires_at FROM resume_event_lease WHERE event_id=?`)
      .get(eventId) as {project_id:string;thread_id:string;state:"pending"|"claimed"|"completed";lease_expires_at:string|null};
    if (row.project_id !== projectId || row.thread_id !== threadId) return { status:"conflict", eventId };
    if (row.state === "completed") return { status:"replay", eventId };
    if (row.state === "claimed" && row.lease_expires_at! > nowText) return { status:"busy", eventId };
    const update = this.database.prepare(`UPDATE resume_event_lease SET state='claimed',lease_token=?,lease_expires_at=?,
      claim_count=claim_count+1,updated_at=? WHERE event_id=? AND project_id=? AND thread_id=? AND state <> 'completed'
      AND (state='pending' OR lease_expires_at <= ?)`).run(token, expiresAt, nowText, eventId, projectId, threadId, nowText);
    if (!Number(update.changes)) return { status:"busy", eventId };
    return { status:"claimed", eventId, leaseToken:token, expiresAt };
  }

  finish(eventId: string, leaseToken: string, outcome: "completed" | "failed"): boolean {
    if (!eventId || !leaseToken) return false;
    const now = new Date(this.clock()).toISOString();
    const update = this.database.prepare(`UPDATE resume_event_lease SET state=?,lease_token=NULL,lease_expires_at=NULL,updated_at=?
      WHERE event_id=? AND lease_token=? AND state='claimed'`).run(
      outcome === "completed" ? "completed" : "pending", now, eventId, leaseToken,
    );
    return Number(update.changes) === 1;
  }
}
