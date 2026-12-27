import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalOutcomeQueue, type OutcomeEvent } from "../../SDD_v4/skill_registry/outcomes/outcome-queue.js";

const event: OutcomeEvent = { eventId:"e-1", projectId:"p-1", revision:3, result:"PASS", simulated:false,
  delivery:"confirmed", used:true, versionIds:["v-1"], evidenceRefs:["test-1"], occurredAt:"2026-12-24T00:00:00.000Z" };

test("SQLite queue is atomic across instances, deduplicates, backs off, retries and retains delivery state", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sdd-outcome-"));
  const queue = new LocalOutcomeQueue(join(dir, "queue.sqlite"), 30, 25);
  const other = new LocalOutcomeQueue(join(dir, "queue.sqlite"), 30, 25);
  try {
    assert.equal(queue.enqueue(event).status, "queued");
    assert.equal(other.enqueue({ ...event }).status, "duplicate");
    assert.equal(other.enqueue({ ...event, result:"FAIL" }).status, "conflict");
    assert.deepEqual(await queue.flush(async () => { throw new Error("offline"); }), { sent:0, failed:1 });
    assert.deepEqual(await queue.flush(async () => {}), { sent:0, failed:0 });
    await new Promise(resolve => setTimeout(resolve, 40));
    let received: OutcomeEvent | undefined;
    assert.deepEqual(await queue.flush(async (value) => { received = value; }), { sent:1, failed:0 });
    assert.deepEqual(received, event);
    assert.deepEqual(await queue.flush(async () => {}), { sent:0, failed:0 });
  } finally { other.close(); queue.close(); rmSync(dir, { recursive:true, force:true }); }
});
