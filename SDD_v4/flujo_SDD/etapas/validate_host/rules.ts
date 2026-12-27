import type { GraphState } from "@sdd-v4/domain";
import { receipt, runValidationScript } from "../../validation/validation-nodes.js";

export async function validateHostNode(state: GraphState): Promise<Partial<GraphState>> {
  const result = await runValidationScript(new URL("./check-host-capabilities.mjs", import.meta.url));
  const pass = result.nodeSupported === true && result.gitAvailable === true && result.localFilesystem === true;
  return {
    stage: "setup_worktree",
    checks: [...state.checks, receipt(
      state,
      "validate_host",
      pass
        ? "Preflight local ejecutado: filesystem y Git disponibles; sin red ni nube."
        : "Host no soportado.",
      pass,
    )],
    terminalStatus: pass ? "running" : "blocked",
  };
}
