// Loaded only by the disposable integration runner. Replace the SDK with deterministic turns.
import { PythonRefinementRuntime } from "../../SDD_v4/agent_session/adapters/refinement/runtime.js";
import { runPythonRefinement } from "../../SDD_v4/agent_session/adapters/refinement/python-bridge.js";
if (!process.env.PGHOST?.startsWith("/tmp/sdd-closure.")) throw Error("Disposable DB required");
const polls = new Set<string>();
PythonRefinementRuntime.prototype.refineTask = async function(state, task) {
  // A read of the unresolved question must work through the actual bridge without starting Copilot.
  if (polls.delete(task.id)) return runPythonRefinement(state, task);
  const result = await runPythonRefinement(state, task, process.env.MCP_SDD_HOST_DATABASE_URL, "../tests/copilot-turns/replay_backend.py");
  if (result.status === "waiting") polls.add(task.id);
  return result;
};
await import("../../SDD_v4/packages/backend/src/server.js");
