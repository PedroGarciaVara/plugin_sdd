import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import { factoryConfiguration } from "../src/factory_software/configuration/index.js";
import { qualityHealthMatrix } from "../src/factory_software/quality-health.js";

test("quality/health matrix exposes executable and optional verification signals", async () => {
  const matrix = await qualityHealthMatrix(
    factoryConfiguration({ SDD_AGENT_SANDBOX: "1" }),
    {
      mode: "test",
      hostApprovalReady: true,
      health: async () => ({
        healthy: true,
        detail: "MCP fixture",
      }),
    },
    resolve(import.meta.dirname, "../../.."),
  );

  assert.ok(matrix.signals.find(signal => signal.id === "quality.typecheck")?.command);
  assert.equal(
    matrix.signals.find(signal => signal.id === "runtime.agent-sandbox")?.status,
    "pass",
  );
  assert.equal(
    matrix.signals.find(signal => signal.id === "integration.mcp")?.status,
    "pass",
  );
  assert.ok(matrix.signals.some(signal =>
    signal.id === "integration.e2e" && signal.status === "available",
  ));
  assert.ok(matrix.signals.some(signal =>
    signal.id === "integration.registry" && signal.status === "available",
  ));
});
