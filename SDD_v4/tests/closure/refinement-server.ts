// Loaded only by the disposable integration runner. Replace the SDK with deterministic turns.
import { McpSddTraceability } from "../../packages/backend/src/mcp_sdd/index.js";
import { runPythonRefinement } from "../../packages/backend/src/refinement-bridge.js";
if (!process.env.PGHOST?.startsWith("/tmp/sdd-closure.")) throw Error("Disposable DB required");
const polls = new Set<string>();
McpSddTraceability.prototype.refineTask = async function(state, task) {
  // A read of the unresolved question must work through the actual bridge without starting Copilot.
  if (polls.delete(task.id)) return runPythonRefinement(state, task);
  const result = await runPythonRefinement(state, task, process.env.MCP_SDD_HOST_DATABASE_URL, "tests/copilot-turns/replay_backend.py");
  if (result.status === "waiting") polls.add(task.id);
  return result;
};
await import("../../packages/backend/src/server.js");
