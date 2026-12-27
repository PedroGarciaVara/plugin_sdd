import assert from "node:assert/strict";
import { test } from "node:test";
import { SerialOperationQueue } from "../../SDD_v4/mcp_sdd/adapters/serial-operation-queue.js";

test("serial operation queue never overlaps MCP-style operations", async () => {
  const queue = new SerialOperationQueue();
  const events: string[] = [];
  let active = 0;
  let maximumActive = 0;

  const operation = async (name: string) => queue.run(async () => {
    active += 1;
    maximumActive = Math.max(maximumActive, active);
    events.push(`start:${name}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
    events.push(`end:${name}`);
    active -= 1;
    return name;
  });

  const results = await Promise.all([
    operation("project-a"),
    operation("project-b"),
    operation("project-c"),
  ]);

  assert.deepEqual(results, ["project-a", "project-b", "project-c"]);
  assert.equal(maximumActive, 1);
  assert.deepEqual(events, [
    "start:project-a",
    "end:project-a",
    "start:project-b",
    "end:project-b",
    "start:project-c",
    "end:project-c",
  ]);
});

test("serial operation queue continues after a rejected operation", async () => {
  const queue = new SerialOperationQueue();

  await assert.rejects(queue.run(async () => {
    throw new Error("expected");
  }), /expected/);

  assert.equal(await queue.run(async () => "recovered"), "recovered");
});
