import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export type DeliveryReceipt = { receiptId: string; reportRef: string };
export type DeliveryState = "queued" | "delivered" | "uncertain" | "failed";
export type SimulatedResult = "delivered" | "uncertain" | "failed";
export type DeliveryEnqueue = { status: "queued" | "duplicate" | "conflict" | "approval_required"; receiptId: string };

/** Local simulation of report delivery. It stores references and receipts only. */
export class SimulatedReportDelivery {
  constructor(private readonly db: DatabaseSync, private readonly retryBaseMs = 1000) {
    db.exec(`CREATE TABLE IF NOT EXISTS simulated_report_delivery (
      receipt_id TEXT PRIMARY KEY, report_ref TEXT NOT NULL, payload_hash TEXT NOT NULL,
      state TEXT NOT NULL CHECK(state IN ('queued','delivered','uncertain','failed')),
      attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at TEXT NOT NULL,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );`);
  }

  enqueue(receipt: DeliveryReceipt, explicitlyApproved: boolean): DeliveryEnqueue {
    if (!explicitlyApproved) return { status:"approval_required", receiptId:receipt.receiptId };
    if (!/^[\w:.-]{1,128}$/.test(receipt.receiptId) || !/^[\w:./-]{1,256}$/.test(receipt.reportRef))
      throw new Error("Invalid delivery reference");
    const hash = createHash("sha256").update(`${receipt.receiptId}\0${receipt.reportRef}`).digest("hex");
    const now = new Date().toISOString();
    const inserted = this.db.prepare(`INSERT INTO simulated_report_delivery(receipt_id,report_ref,payload_hash,state,next_attempt_at,created_at,updated_at)
      VALUES(?,?,?,'queued',?,?,?) ON CONFLICT(receipt_id) DO NOTHING`)
      .run(receipt.receiptId, receipt.reportRef, hash, now, now, now);
    if (Number(inserted.changes)) return { status:"queued", receiptId:receipt.receiptId };
    const old = this.db.prepare("SELECT payload_hash FROM simulated_report_delivery WHERE receipt_id=?").get(receipt.receiptId) as {payload_hash:string}|undefined;
    return { status:old?.payload_hash === hash ? "duplicate" : "conflict", receiptId:receipt.receiptId };
  }

  /** Applies a local simulated outcome; uncertain results remain eligible after exponential backoff. */
  simulate(receiptId: string, result: SimulatedResult, now = new Date()): boolean {
    const row = this.db.prepare("SELECT state,attempts,next_attempt_at FROM simulated_report_delivery WHERE receipt_id=?").get(receiptId) as
      {state:DeliveryState;attempts:number;next_attempt_at:string}|undefined;
    if (!row || row.state === "delivered" || row.state === "failed" || row.next_attempt_at > now.toISOString()) return false;
    const attempts = row.attempts + 1;
    const delay = Math.min(3600_000, this.retryBaseMs * 2 ** Math.min(row.attempts, 12));
    const state: DeliveryState = result;
    const next = result === "uncertain" ? new Date(now.getTime() + delay).toISOString() : now.toISOString();
    this.db.prepare("UPDATE simulated_report_delivery SET state=?,attempts=?,next_attempt_at=?,updated_at=? WHERE receipt_id=?")
      .run(state, attempts, next, now.toISOString(), receiptId);
    return true;
  }

  get(receiptId: string): { receiptId: string; reportRef: string; state: DeliveryState; attempts: number; nextAttemptAt: string } | undefined {
    const row = this.db.prepare("SELECT receipt_id,report_ref,state,attempts,next_attempt_at FROM simulated_report_delivery WHERE receipt_id=?").get(receiptId) as
      {receipt_id:string;report_ref:string;state:DeliveryState;attempts:number;next_attempt_at:string}|undefined;
    return row && { receiptId:row.receipt_id, reportRef:row.report_ref, state:row.state, attempts:row.attempts, nextAttemptAt:row.next_attempt_at };
  }
}
