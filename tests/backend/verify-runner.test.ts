import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { verifyWorktree } from "../../SDD_v4/flujo_SDD/adapters/git-adapter.js";

const exec = promisify(execFile);

async function createRepo(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "sdd-v4-verify-runner-"));
  await exec("git", ["init", "-q"], { cwd: root });
  await writeFile(join(root, "README.md"), "# temp\n", "utf8");
  await exec("git", ["add", "README.md"], { cwd: root });
  await exec("git", ["-c", "user.name=SDD Local", "-c", "user.email=sdd@localhost", "commit", "-q", "-m", "init"], { cwd: root });
  return root;
}

test("verifyWorktree uses npm test when package.json has test script and strips sensitive env", async () => {
  const root = await createRepo();
  await writeFile(join(root, "runner.cjs"), [
    "console.log('RUNNER=npm-test');",
    "console.log('DATABASE_URL=' + (process.env.DATABASE_URL ?? ''));",
    "console.log('MCP_SDD_SECRET=' + (process.env.MCP_SDD_SECRET ?? ''));",
    "console.log('# tests 1');",
    "console.log('# pass 1');",
  ].join("\n"), "utf8");
  await writeFile(join(root, "package.json"), JSON.stringify({
    name: "runner-selection",
    private: true,
    scripts: { test: "node runner.cjs" },
  }, null, 2), "utf8");
  await writeFile(join(root, "change.txt"), "pending", "utf8");

  const previousDatabase = process.env.DATABASE_URL;
  const previousMcp = process.env.MCP_SDD_SECRET;
  process.env.DATABASE_URL = "postgres://secret";
  process.env.MCP_SDD_SECRET = "token";
  try {
    const result = await verifyWorktree(root);
    assert.equal(result.passed, true);
    assert.equal(result.output.includes("RUNNER=npm-test"), true);
    assert.equal(result.output.includes("DATABASE_URL="), true);
    assert.equal(result.output.includes("DATABASE_URL=postgres://secret"), false);
    assert.equal(result.output.includes("MCP_SDD_SECRET="), true);
    assert.equal(result.output.includes("MCP_SDD_SECRET=token"), false);
  } finally {
    if (previousDatabase === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDatabase;
    if (previousMcp === undefined) delete process.env.MCP_SDD_SECRET;
    else process.env.MCP_SDD_SECRET = previousMcp;
    await rm(root, { recursive: true, force: true });
  }
});

test("verifyWorktree installs the browser matching the project's Playwright version", async () => {
  const root = await createRepo();
  const browserPath = join(root, "browser-cache");
  try {
    await mkdir(browserPath, { recursive: true });
    await writeFile(join(root, "package.json"), JSON.stringify({
      name: "browser-runner",
      private: true,
      devDependencies: { "@playwright/test": "1.0.0" },
      scripts: { test: "node runner.cjs" },
    }, null, 2), "utf8");
    await writeFile(join(root, "runner.cjs"), "console.log('# tests 1\\n# pass 1');\n", "utf8");
    await writeFile(join(root, "change.txt"), "pending", "utf8");
    const bin = join(root, "node_modules", ".bin");
    await mkdir(bin, { recursive: true });
    const playwright = join(bin, "playwright");
    await writeFile(playwright, [
      "#!/usr/bin/env node",
      "const fs = require('node:fs');",
      "fs.writeFileSync(process.env.PLAYWRIGHT_BROWSERS_PATH + '/installed-revision', 'project-version');",
    ].join("\n"), "utf8");
    await chmod(playwright, 0o755);

    const result = await verifyWorktree(root, { browserPath });
    assert.equal(result.passed, true, result.output);
    assert.equal(await readFile(join(browserPath, "installed-revision"), "utf8"), "project-version");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("verifyWorktree uses node --test autodetection when test script is missing", async () => {
  const root = await createRepo();
  await writeFile(join(root, "package.json"), JSON.stringify({
    name: "node-fallback",
    private: true,
    scripts: { build: "node -e \"console.log('build')\"" },
  }, null, 2), "utf8");
  await writeFile(join(root, "autodetect.test.cjs"), "require('node:test')('autodetect', () => {});\n", "utf8");
  await writeFile(join(root, "change.txt"), "pending", "utf8");

  try {
    const result = await verifyWorktree(root);
    assert.equal(result.passed, true);
    assert.equal(result.output.includes("autodetect"), true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("verifyWorktree fails when zero tests are executed", async () => {
  const root = await createRepo();
  await writeFile(join(root, "runner.cjs"), [
    "console.log('RUNNER=npm-test');",
    "console.log('# tests 0');",
    "console.log('# pass 0');",
  ].join("\n"), "utf8");
  await writeFile(join(root, "package.json"), JSON.stringify({
    name: "zero-tests",
    private: true,
    scripts: { test: "node runner.cjs" },
  }, null, 2), "utf8");
  await writeFile(join(root, "change.txt"), "pending", "utf8");

  try {
    const result = await verifyWorktree(root);
    assert.equal(result.passed, false);
    assert.equal(result.output.includes("No se ejecutaron pruebas."), true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("verifyWorktree keeps Node test counts when a combined npm test later fails", async () => {
  const root = await createRepo();
  await writeFile(join(root, "runner.cjs"), [
    "console.log('# tests 2');",
    "console.log('# pass 2');",
    "console.log('# fail 0');",
    "process.exitCode = 1;",
  ].join("\n"), "utf8");
  await writeFile(join(root, "package.json"), JSON.stringify({
    name: "combined-runner",
    private: true,
    scripts: { test: "node runner.cjs" },
  }, null, 2), "utf8");
  await writeFile(join(root, "change.txt"), "pending", "utf8");

  try {
    const result = await verifyWorktree(root);
    assert.equal(result.passed, false);
    assert.match(result.output, /Node tests: ran=2, passed=2, failures=0, skipped=0/);
    assert.equal(result.output.includes("No se ejecutaron pruebas."), false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("calculator module without package.json or HTML passes verification and integrity", async () => {
  const root = await createRepo();
  try {
    await writeFile(join(root, "sum.mjs"), "export const sum = (a,b) => a+b;");
    await writeFile(join(root, "sum.test.mjs"), `
      import test from "node:test";
      import assert from "node:assert/strict";
      import { sum } from "./sum.mjs";
      test("sum", () => assert.equal(sum(2, 3), 5));
    `);
    const result = await verifyWorktree(root);
    assert.ok(result.passed, result.output);
    const { validateReleaseIntegrityNode } = await import("../../SDD_v4/flujo_SDD/etapas/validate_release_integrity/rules.js");
    const state = { worktreePath: root, checks: [] } as unknown as import("@sdd-v4/domain").GraphState;
    assert.equal((await validateReleaseIntegrityNode(state)).terminalStatus, "blocked");
    for (const file of ["spec.md", "task_plan.md", "test-results.md"]) {
      await writeFile(join(root, file), "Sumar 2 y 3 da 5.");
    }
    assert.equal((await validateReleaseIntegrityNode(state)).terminalStatus, "awaiting_approval");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
