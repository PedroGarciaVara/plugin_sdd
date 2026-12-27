import { execFile } from "node:child_process";
import { dirname, resolve } from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import type { CheckReceipt, GraphState } from "@sdd-v4/domain";
import { validateRequirementText } from "@sdd-v4/domain";
import {
  childProcessEnvironment,
  factoryConfiguration,
} from "./factory_software/configuration/index.js";

const exec = promisify(execFile);
const scriptsRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../scripts");

async function runValidationScript(name: string, args: string[] = []): Promise<Record<string, unknown>> {
  const configuration = factoryConfiguration();
  const { stdout } = await exec(process.execPath, [resolve(scriptsRoot, name), ...args], {
    env: childProcessEnvironment(configuration.runtime.processEnvironment ?? {}),
    timeout: 10_000,
  }).catch((error: { code?: number; stdout?: string }) => {
    if (name === "release-integrity.mjs" && error.code === 1 && error.stdout) {
      return { stdout: error.stdout };
    }
    throw error;
  });
  return JSON.parse(stdout) as Record<string, unknown>;
}

function receipt(state: GraphState, node: string, summary: string, pass = true): CheckReceipt {
  return {
    node,
    conclusion: pass ? "pass" : "blocked",
    code: pass ? `${node.toUpperCase()}_PASS` : `${node.toUpperCase()}_BLOCKED`,
    summary,
    at: new Date().toISOString(),
  };
}

export async function validateRuntimeNode(state: GraphState): Promise<Partial<GraphState>> {
  const result = await runValidationScript("check-node-version.mjs");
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

export async function validateHostNode(state: GraphState): Promise<Partial<GraphState>> {
  const result = await runValidationScript("check-host-capabilities.mjs");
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

export function validateRequirementNode(state: GraphState): Partial<GraphState> {
  const result = validateRequirementText(state.requirementText);
  return {
    validated: result.valid,
    stage: result.valid ? "specification_approval" : "terminal",
    checks: [...state.checks, receipt(
      state,
      "validate_requirement",
      result.valid ? "Historia y criterio de aceptación verificables." : result.errors.join(" "),
      result.valid,
    )],
    terminalStatus: result.valid ? "running" : "blocked",
  };
}

export async function prepareValidationManifestNode(state: GraphState): Promise<Partial<GraphState>> {
  const encoded = Buffer.from(JSON.stringify({
    requirementId: state.requirementId,
    specification: state.specMarkdown,
    plan: state.taskPlanMarkdown,
  })).toString("base64url");
  const result = await runValidationScript("validation-manifest.mjs", [encoded]);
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

export async function validateReleaseIntegrityNode(state: GraphState): Promise<Partial<GraphState>> {
  if (!state.worktreePath) throw new Error("La integridad requiere un worktree.");
  const result = await runValidationScript("release-integrity.mjs", [state.worktreePath]);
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

export function verifyDeterministicNode(
  state: GraphState,
  passed: boolean,
  summary: string,
): Partial<GraphState> {
  const retryable = !passed && state.attempt < state.maxRetries;
  return {
    stage: passed ? "validate_release_integrity" : retryable ? "implement" : "terminal",
    attempt: state.attempt,
    checks: [...state.checks, receipt(
      state,
      "verify_deterministic",
      summary + " (check determinista host-owned de SDD v4).",
      passed,
    )],
    terminalStatus: retryable || passed ? "running" : "blocked",
  };
}
