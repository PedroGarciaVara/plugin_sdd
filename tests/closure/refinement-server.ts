// Loaded only by the disposable integration runner. Replace the SDK with deterministic turns.
import { PythonRefinementRuntime } from "../../SDD_v4/agent_session/adapters/refinement/runtime.js";
import { runPythonRefinement } from "../../SDD_v4/agent_session/adapters/refinement/python-bridge.js";
import { AgentRuntime } from "../../SDD_v4/agent_session/index.js";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

if (!process.env.PGHOST?.startsWith("/tmp/sdd-closure.")) throw Error("Disposable DB required");

// The replay requires two named deliverables and a real verification suite.
const launch = AgentRuntime.prototype.launch;
AgentRuntime.prototype.launch = async function(input) {
  const session = await launch.call(this, input);
  const root = input.workingDirectory;
  if (input.phase === "planning") {
    await writeFile(resolve(root, "task_plan.md"),
      "1. API Python y base SQLite [app.py]\n2. Formulario de altas [index.html]\n");
  } else if (input.phase === "testing") {
    await mkdir(resolve(root, "tests"), { recursive: true });
    await copyFile(resolve(import.meta.dirname, "../fixtures/formulario-sqlite/tests/test_app.py"),
      resolve(root, "tests/test_app.py"));
  }
  return session;
};
const polls = new Map<string, "pending" | "checked">();
PythonRefinementRuntime.prototype.refineTask = async function(state, task) {
  // A read of the unresolved question must work through the actual bridge without starting Copilot.
  if (polls.get(task.id) === "pending") {
    polls.set(task.id, "checked");
    return runPythonRefinement(state, task);
  }
  const result = await runPythonRefinement(state, task, process.env.MCP_SDD_HOST_DATABASE_URL, "../tests/copilot-turns/replay_backend.py");
  if (result.status === "waiting" && !polls.has(task.id)) polls.set(task.id, "pending");
  return result;
};
await import("../../SDD_v4/packages/backend/src/server.js");
