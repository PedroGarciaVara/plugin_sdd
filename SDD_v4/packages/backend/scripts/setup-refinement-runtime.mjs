#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const runtime = process.env.SDD_REFINEMENT_RUNTIME_DIR
  ? resolve(process.env.SDD_REFINEMENT_RUNTIME_DIR)
  : join(homedir(), ".cache", "sdd-v4", "refinement");
const venv = join(runtime, "venv");
const requirements = resolve(here, "../src/agents/adapters/refinement/requirements.txt");

function run(command, args) {
  const result = spawnSync(command, args, { stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

mkdirSync(runtime, { recursive: true, mode: 0o700 });
run(process.env.PYTHON ?? "python3", ["-m", "venv", venv]);
const python = process.platform === "win32" ? join(venv, "Scripts", "python.exe") : join(venv, "bin", "python");
run(python, ["-m", "pip", "install", "-r", requirements]);
run(python, ["-m", "copilot", "download-runtime", "--in-process"]);

console.log(JSON.stringify({
  ok: true,
  python,
  sdk: "microsoft-copilot-sdk 2.0.16",
  runtime,
}, null, 2));
