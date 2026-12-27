import { DatabaseSync } from "node:sqlite";
import type { AgentSession } from "@sdd-v4/domain";
import { UsageMeter } from "../packages/backend/src/agents/index.js";

const path = process.argv[2];
if (!path) throw new Error("Indica la base SQLite del escenario que quieres medir.");
const db = new DatabaseSync(path, { readOnly: true });
try {
  const sessions = [];
  for (const row of db.prepare("SELECT payload FROM agent_sessions ORDER BY rowid").iterate()) {
    const session = JSON.parse(String(row.payload)) as AgentSession;
    if (session.runtime !== "copilot") continue;
    let usage = session.usage;
    if (!usage) {
      const meter = new UsageMeter();
      meter.write(Buffer.from(session.output));
      usage = meter.finish();
      usage.source = "retained-output";
      usage.truncated ||= session.output.length >= (session.status === "completed" ? 120000 : 60000);
    }
    const duration = session.finishedAt ? Date.parse(session.finishedAt) - Date.parse(session.startedAt) : NaN;
    sessions.push({
      phase: session.phase, requestedModel: session.model, status: session.status,
      durationMs: duration >= 0 ? duration : null, ...usage,
    });
  }
  const samples = sessions.reduce((n, s) => n + s.promptSamples, 0);
  const sum = sessions.reduce((n, s) => n + s.promptSamples * (s.meanPromptTokens ?? 0), 0);
  const peak = sessions.reduce((n, s) => Math.max(n, s.maxPromptTokens ?? 0), 0);
  console.log(JSON.stringify({
    promptSamples: samples, meanPromptTokens: samples ? sum / samples : null,
    maxPromptTokens: samples ? peak : null, sessions,
  }, null, 2));
} finally {
  db.close();
}
