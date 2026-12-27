import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { SimulatedReportDelivery } from "../../SDD_v4/skill_optimization/report-delivery.js";

test("simulated report delivery requires approval, deduplicates receipts and backs off uncertain outcomes", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const queue = new SimulatedReportDelivery(db, 100);
    const receipt = { receiptId:"receipt-1", reportRef:"reports/run-1/report.json" };
    assert.equal(queue.enqueue(receipt, false).status, "approval_required");
    assert.equal(queue.enqueue(receipt, true).status, "queued");
    assert.equal(queue.enqueue(receipt, true).status, "duplicate");
    assert.equal(queue.enqueue({...receipt, reportRef:"reports/run-2/report.json"}, true).status, "conflict");
    const now = new Date(queue.get(receipt.receiptId)!.nextAttemptAt);
    assert.equal(queue.simulate(receipt.receiptId, "uncertain", now), true);
    assert.equal(queue.simulate(receipt.receiptId, "delivered", now), false);
    assert.equal(queue.simulate(receipt.receiptId, "delivered", new Date(now.getTime()+100)), true);
    assert.equal(queue.get(receipt.receiptId)?.state, "delivered");
    assert.equal(queue.get(receipt.receiptId)?.attempts, 2);
  } finally { db.close(); }
});
