import assert from "node:assert/strict";
import test from "node:test";
import { UsageMeter } from "../../SDD_v4/agent_session/index.js";

function checkpoint(id: string, tokens: number, cached: number | null, cost: number) {
  return JSON.stringify({ type: "session.usage_checkpoint", id, data: {
    totalNanoAiu: cost,
    promptCacheBreakState: [{ lastActiveModel: "sample", models: {
      sample: { prompt_tokens: tokens, cache_read: cached, cache_details_reported: cached !== null },
      stale: { prompt_tokens: 300000 },
    } }],
  } });
}

const message = JSON.stringify({ type: "assistant.message", data: {
  model: "sample", messageId: "msg", content: "texto privado á", outputTokens: 7,
} });

test("JSONL fragmentado, eventos repetidos, coste acumulado y última línea sin salto", () => {
  const meter = new UsageMeter();
  const first = checkpoint("a", 100, 25, 4);
  const bytes = Buffer.from([message, message, first, first, checkpoint("b", 200, 125, 9)].join("\r\n"));
  for (const byte of bytes) meter.write(Buffer.from([byte]));
  assert.deepEqual(meter.finish(), {
    source: "stdout", truncated: false, models: ["sample"], promptSamples: 2,
    meanPromptTokens: 150, maxPromptTokens: 200, freshInputTokens: 150,
    cachedInputTokens: 150, outputTokens: 7, costNanoAiu: 9,
  });
});

test("distingue ceros, datos ausentes, línea corrupta y caché incompleta", () => {
  const meter = new UsageMeter();
  assert.equal(meter.snapshot().costNanoAiu, null);
  meter.write(Buffer.from("{bad}\n" + checkpoint("a", 0, 0, 0) + "\n"));
  assert.equal(meter.snapshot().freshInputTokens, 0);
  assert.equal(meter.snapshot().costNanoAiu, 0);
  meter.write(Buffer.from(checkpoint("b", 40, null, 2)));
  const usage = meter.finish();
  assert.equal(usage.truncated, true);
  assert.equal(usage.meanPromptTokens, 20);
  assert.equal(usage.freshInputTokens, null);
  assert.equal(usage.cachedInputTokens, null);
  assert.equal(usage.outputTokens, null);
});

