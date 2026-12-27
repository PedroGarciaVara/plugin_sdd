import type { GraphState } from "@sdd-v4/domain";
import { receipt, runValidationScript } from "../../validation/validation-nodes.js";

export async function validateRuntimeNode(state: GraphState): Promise<Partial<GraphState>> {
  const result = await runValidationScript(new URL("./check-node-version.mjs", import.meta.url));
  const pass = result.supported === true;
  return {
    stage: "validate_host",
    checks: [...state.checks, receipt(
      state,
      "validate_runtime",
      pass
        ? "Preflight local ejecutado: Node 22 soportado."
        : `El preflight rechazó el runtime: ${String(result.node)}.`,
      pass,
    )],
    terminalStatus: pass ? "running" : "blocked",
  };
}
