import { spawn } from "node:child_process";
import { resolve } from "node:path";
import type { ExecutionTask, GraphState } from "@sdd-v4/domain";
import type { RefinementResult } from "../../../flujo_SDD/ports/refinement.js";
import {
  factoryConfiguration,
  type FactoryConfiguration,
} from "../../../project_configuration/runtime/index.js";

export type { RefinementResult } from "../../../flujo_SDD/ports/refinement.js";

const root = resolve(import.meta.dirname, "../../..");
const safeError = "Python refinement failed";
const maxStdoutBytes = 1024 * 1024;

function validStep(step: Record<string, unknown>) {
  return step && ["session", "summary", "question", "addition"].every(k => typeof step[k] === "string")
    && ["attempt", "iteration", "turns", "duration"].every(k => Number.isSafeInteger(step[k]))
    && ["revision", "version"].every(k => step[k] === null || Number.isSafeInteger(step[k]))
    && typeof step.parsed === "boolean" && (step.gate === null || typeof step.gate === "boolean")
    && ["", "approve", "reject", "pending"].some(value => step.decision === value)
    && Array.isArray(step.findings) && step.findings.every(f => typeof f === "string");
}

export function parseRefinementResult(stdout: string): RefinementResult {
  try {
    const value: unknown = JSON.parse(stdout);
    if (!value || typeof value !== "object") throw new Error();
    const result = value as Record<string, unknown>;
    if (
      typeof result.status !== "string" ||
      !["passed", "waiting", "blocked", "retry"].includes(result.status) ||
      (result.status === "retry" && result.reason !== "registration_unavailable") ||
      (result.status === "passed" && (result.reason !== "review_passed" ||
        typeof result.review_digest !== "string" || !/^[a-f0-9]{64}$/.test(result.review_digest) || !result.spec || !result.task_text || !result.acceptance_checks)) ||
      (result.status === "waiting" && !result.question_id) ||
      typeof result.reason !== "string" ||
      (result.timeline !== undefined && (!Array.isArray(result.timeline) || !result.timeline.every(validStep))) ||
      !Array.isArray(result.session_ids) ||
      !result.session_ids.every((id) => typeof id === "string") ||
      (result.question_id !== undefined && typeof result.question_id !== "string") ||
      (result.spec !== undefined && typeof result.spec !== "string") ||
      (result.task_text !== undefined && typeof result.task_text !== "string") ||
      (result.acceptance_checks !== undefined &&
        (!Array.isArray(result.acceptance_checks) ||
          !result.acceptance_checks.every((check) => typeof check === "string")))
    ) throw new Error();
    return result as RefinementResult;
  } catch {
    throw new Error(safeError);
  }
}

export async function runPythonRefinement(
  state: GraphState,
  task: ExecutionTask,
  hostDatabaseUrl?: string,
  entrypoint?: string,
  configuration: FactoryConfiguration = factoryConfiguration(),
): Promise<RefinementResult> {
  const config = configuration;
  hostDatabaseUrl ??= config.mcpSdd.hostDatabaseUrl;
  entrypoint ??= config.runtime.refinementEntrypoint;
  const databaseUrl = config.runtime.executionDatabaseUrl;

  if (!databaseUrl || !hostDatabaseUrl) throw new Error(safeError);

  const repo = resolve(config.mcpSdd.repositoryPath ?? resolve(root, "mcp_sdd/python"));
  const runtimeRoot = import.meta.dirname;
  const env = {
    HOME: config.runtime.processEnvironment?.home,
    LANG: config.runtime.processEnvironment?.language,
    PYTHONPATH: [runtimeRoot, repo].join(":"),
    DATABASE_URL: databaseUrl,
    MCP_SDD_HOST_DATABASE_URL: hostDatabaseUrl,
    EMBEDDING_PROVIDER: config.runtime.embeddingProvider,
    PATH: [config.runtime.refinementCliDirectory, config.runtime.processEnvironment?.path ?? ""]
      .filter(Boolean).join(":"),
  };
  const payload = {
    project_id: state.mcpTrace.projectId,
    change_id: state.mcpTrace.changeId,
    task_id: task.id,
    requirement_id: state.requirementId,
    worktree: state.worktreePath,
    branch: state.branch,
    project_root: state.projectRoot,
    attempt: state.attempt,
    data_dir: config.dataRoot,
  };

  return new Promise((resolveResult, reject) => {
    const child = spawn(config.runtime.refinementPython,
      ["-B", entrypoint],
      { cwd: root, env, shell: false, stdio: ["pipe", "pipe", "ignore"] });
    const stdout: Buffer[] = [];
    let stdoutBytes = 0;
    let settled = false;
    const finish = (error?: Error, value?: RefinementResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolveResult(value!);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish(new Error(safeError));
    }, 15 * 60 * 1000);

    child.stdout.on("data", (chunk: Buffer) => {
      stdoutBytes += chunk.length;
      if (stdoutBytes > maxStdoutBytes) {
        child.kill();
        finish(new Error(safeError));
        return;
      }
      stdout.push(chunk);
    });
    child.stdin.on("error", () => finish(new Error(safeError)));
    child.on("error", () => finish(new Error(safeError)));
    child.on("close", (code) => {
      if (code !== 0) return finish(new Error(safeError));
      try {
        finish(undefined, parseRefinementResult(Buffer.concat(stdout).toString("utf8")));
      } catch {
        finish(new Error(safeError));
      }
    });
    child.stdin.end(JSON.stringify(payload));
  });
}
