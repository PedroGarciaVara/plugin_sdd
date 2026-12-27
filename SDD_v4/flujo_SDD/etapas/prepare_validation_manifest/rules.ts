import type { GraphState } from "@sdd-v4/domain";
import { receipt, runValidationScript } from "../../validation/validation-nodes.js";

export async function prepareValidationManifestNode(state: GraphState): Promise<Partial<GraphState>> {
  const encoded = Buffer.from(JSON.stringify({
    requirementId: state.requirementId,
    specification: state.specMarkdown,
    plan: state.taskPlanMarkdown,
  })).toString("base64url");
  const result = await runValidationScript(new URL("./validation-manifest.mjs", import.meta.url), [encoded]);
  return {
    stage: "implement",
    checks: [...state.checks, receipt(
      state,
      "prepare_validation_manifest",
      `Manifest local generado con huella ${String(result.sha256).slice(0, 16)}.`,
      typeof result.sha256 === "string",
    )],
  };
}
