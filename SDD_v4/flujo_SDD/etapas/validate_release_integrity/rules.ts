import type { GraphState } from "@sdd-v4/domain";
import { receipt, runValidationScript } from "../../validation/validation-nodes.js";

export async function validateReleaseIntegrityNode(state: GraphState): Promise<Partial<GraphState>> {
  if (!state.worktreePath) throw new Error("La integridad requiere un worktree.");
  const result = await runValidationScript(new URL("./release-integrity.mjs", import.meta.url), [state.worktreePath]);
  const valid = result.valid === true;
  return {
    stage: valid ? "human_approval" : "terminal",
    checks: [...state.checks, receipt(
      state,
      "validate_release_integrity",
      valid
        ? `Integridad local válida: ${String(result.checked)} artefactos comprobados.`
        : `Integridad bloqueada: faltan ${JSON.stringify(result.missing)}, archivos prohibidos ${JSON.stringify(result.forbidden)}.`,
      valid,
    )],
    terminalStatus: valid ? "awaiting_approval" : "blocked",
  };
}
