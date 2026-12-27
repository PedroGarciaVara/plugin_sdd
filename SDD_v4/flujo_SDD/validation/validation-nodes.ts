import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import type { CheckReceipt, GraphState } from "@sdd-v4/domain";
import {
  childProcessEnvironment,
  factoryConfiguration,
} from "../../project_configuration/runtime/index.js";

const exec = promisify(execFile);

export async function runValidationScript(script: URL, args: string[] = []): Promise<Record<string, unknown>> {
  const configuration = factoryConfiguration();
  const { stdout } = await exec(process.execPath, [fileURLToPath(script), ...args], {
    env: childProcessEnvironment(configuration.runtime.processEnvironment ?? {}),
    timeout: 10_000,
  }).catch((error: { code?: number; stdout?: string }) => {
    if (script.pathname.endsWith("/release-integrity.mjs") && error.code === 1 && error.stdout) {
      return { stdout: error.stdout };
    }
    throw error;
  });
  return JSON.parse(stdout) as Record<string, unknown>;
}

export function receipt(state: GraphState, node: string, summary: string, pass = true): CheckReceipt {
  return {
    node,
    conclusion: pass ? "pass" : "blocked",
    code: pass ? `${node.toUpperCase()}_PASS` : `${node.toUpperCase()}_BLOCKED`,
    summary,
    at: new Date().toISOString(),
  };
}
