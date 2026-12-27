import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { SqliteResumeLease } from "../../SDD_v4/flujo_SDD/adapters/sqlite-resume-lease.js";

test("resume lease deduplicates replay, scopes identity, and recovers failed or expired claims", () => {
  const dir = mkdtempSync(join(tmpdir(), "sdd-resume-lease-"));
  const db = new DatabaseSync(join(dir, "state.sqlite"));
  try {
    let now = Date.now();
    const lease = new SqliteResumeLease(db, 20, () => now);
    const first = lease.claim("evt-1", "project-1", "thread-1");
    assert.equal(first.status, "claimed");
    assert.equal(lease.claim("evt-1", "project-1", "thread-1").status, "busy");
    assert.equal(lease.claim("evt-1", "project-2", "thread-1").status, "conflict");
    if (first.status !== "claimed") assert.fail("expected lease");
    assert.equal(lease.finish("evt-1", "stale-token", "completed"), false);
    assert.equal(lease.finish("evt-1", first.leaseToken, "failed"), true);
    const retry = lease.claim("evt-1", "project-1", "thread-1");
    assert.equal(retry.status, "claimed");
    if (retry.status !== "claimed") assert.fail("expected retry lease");
    now += 25;
    const recovered = lease.claim("evt-1", "project-1", "thread-1");
    assert.equal(recovered.status, "claimed");
    if (recovered.status !== "claimed") assert.fail("expected recovered lease");
    assert.equal(lease.finish("evt-1", retry.leaseToken, "completed"), false);
    assert.equal(lease.finish("evt-1", recovered.leaseToken, "completed"), true);
    assert.equal(lease.claim("evt-1", "project-1", "thread-1").status, "replay");
  } finally { db.close(); rmSync(dir, {recursive:true,force:true}); }
});
