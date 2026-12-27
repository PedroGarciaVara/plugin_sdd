import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { mkdtemp, rm, mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);

export async function initializeProject(path: string, initializeGit: boolean): Promise<void> {
  const root = resolve(path);
  await mkdir(root, { recursive: true });
  if (initializeGit) {
    await exec("git", ["init", "-q"], { cwd: root });
    const hasCommit = await exec("git", ["rev-parse", "--verify", "HEAD"], { cwd: root })
      .then(() => true)
      .catch(() => false);
    if (hasCommit) return;
    await writeFile(join(root, "README.md"), "# Local SDD project\n", { flag: "wx" }).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "EEXIST") throw error;
    });
    await exec("git", ["add", "README.md"], { cwd: root });
    await exec("git", ["-c", "user.name=SDD Local", "-c", "user.email=sdd@localhost",
      "commit", "-q", "-m", "chore: initialize project"], { cwd: root });
  }
}

export async function setupWorktree(repoRoot: string, requirementId: string): Promise<{ path: string; branch: string }> {
  await stat(join(repoRoot, ".git"));
  await ignoreWorktreeDirectory(repoRoot);
  // A retry must preserve earlier worktrees, including uncommitted agent output.
  const run = `${requirementId}-${randomUUID()}`;
  const branch = `sdd-${run}`;
  const path = join(repoRoot, ".sdd-worktrees", run);
  await mkdir(join(repoRoot, ".sdd-worktrees"), { recursive: true });
  await exec("git", ["worktree", "add", "-q", "-b", branch, path], { cwd: repoRoot });
  return { path, branch };
}

export async function ignoreWorktreeDirectory(repoRoot: string): Promise<void> {
  const { stdout } = await exec("git", ["rev-parse", "--git-path", "info/exclude"], { cwd: repoRoot });
  const excludePath = resolve(repoRoot, stdout.trim());
  const existing = await readFile(excludePath, "utf8").catch(() => "");
  const entry = ".sdd-worktrees/\n";
  if (existing.split(/\r?\n/).includes(".sdd-worktrees/")) return;
  await writeFile(excludePath, `${existing}${existing.endsWith("\n") || !existing ? "" : "\n"}${entry}`, "utf8");
}

async function findNodeTestFiles(path: string): Promise<boolean> {
  async function scan(current: string): Promise<boolean> {
    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
      throw error;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (["node_modules", ".git", ".sdd-worktrees", ".sdd-agent", "__pycache__"].includes(entry.name)) continue;
        if (await scan(join(current, entry.name))) return true;
      } else if (entry.isFile() && /\.(?:test|spec)\.(?:[cm]?js|[cm]?ts)$/i.test(entry.name)) {
        return true;
      }
    }
    return false;
  }
  return scan(path);
}

async function findPythonTestFiles(path: string): Promise<string[]> {
  const matches: string[] = [];
  async function scan(current: string): Promise<void> {
    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }
    for (const entry of entries) {
      const next = join(current, entry.name);
      if (entry.isDirectory()) {
        if (["node_modules", ".git", ".sdd-worktrees", ".sdd-agent", "__pycache__", ".venv", "venv"].includes(entry.name)) continue;
        await scan(next);
      } else if (entry.isFile() && /^test_[^/]*\.py$/i.test(entry.name)) {
        matches.push(next);
      }
    }
  }
  await scan(path);
  return matches;
}

export async function verifyWorktree(path: string, options: { browserPath?: string } = {}): Promise<{
  passed: boolean;
  diff: string;
  output: string;
}> {
  const status = await exec("git", ["status", "--short"], { cwd: path });
  const diff = await exec("git", ["diff", "--stat"], { cwd: path });
  const untracked = await exec("git", ["ls-files", "--others", "--exclude-standard"], { cwd: path });
  let passed = status.stdout.trim().length > 0;
  let output = "No se detectaron cambios.";
  try {
    const environment: NodeJS.ProcessEnv = { ...process.env, CI: "1" };
    delete environment.NODE_TEST_CONTEXT;
    delete environment.PYTHONPYCACHEPREFIX;
    environment.PYTHONDONTWRITEBYTECODE = "1";
    for (const key of Object.keys(environment)) {
      if (
        key === "DATABASE_URL"
        || key.startsWith("MCP_SDD_")
        || key === "PGHOST"
        || /^(PG|POSTGRES|MYSQL|MSSQL|REDIS|DATABASE|DB)[A-Z0-9_]*(USER|PASS|PASSWORD|HOST|PORT|DATABASE|URL)/i.test(key)
        || /(TOKEN|SECRET|API_KEY|PASSWORD|CREDENTIAL|PRIVATE_KEY)/i.test(key)
      ) {
        delete environment[key];
      }
    }
    const runnerOutputs: string[] = [];
    let runnerPassed = true;
    let runnerCount = 0;

    let command = "node";
    let args = ["--test"];
    let useNode = true;
    let packageRequiresPlaywright = false;
    try {
      const pkg = JSON.parse(await readFile(join(path, "package.json"), "utf8")) as {
        scripts?: Record<string, unknown>;
        dependencies?: Record<string, unknown>;
        devDependencies?: Record<string, unknown>;
      };
      const dependencies = { ...pkg.dependencies, ...pkg.devDependencies };
      packageRequiresPlaywright = "@playwright/test" in dependencies || "playwright" in dependencies;
      if (typeof pkg.scripts?.test === "string" && pkg.scripts.test.trim().length > 0) {
        command = "npm";
        args = ["test"];
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }

    if (options.browserPath) environment["PLAYWRIGHT" + "_BROWSERS_PATH"] = options.browserPath;

    // Install declared project dependencies before running its test script.
    if (command === "npm" && await stat(join(path, "package-lock.json")).then(() => true).catch(() => false)) {
      const installEnv = { ...environment };
      if (options.browserPath) {
        installEnv["PLAYWRIGHT" + "_BROWSERS_PATH"] = options.browserPath;
      }
      await exec("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], {
        cwd: path,
        env: installEnv,
        timeout: 120_000,
      });
      Object.assign(environment, installEnv);
    }

    // Install the browser revision selected by the project's own lockfile.
    if (options.browserPath && packageRequiresPlaywright) {
      await exec("npm", ["exec", "--", "playwright", "install", "chromium"], {
        cwd: path,
        env: environment,
        timeout: 180_000,
      });
    }

    const pythonApp = await stat(join(path, "app.py")).then(() => true).catch(() => false);
    const pythonTestFiles = pythonApp ? await findPythonTestFiles(path) : [];
    const pythonTests = pythonTestFiles.length > 0;

    if (!pythonTests) {
      useNode = true;
    } else if (command === "npm") {
      useNode = true;
    } else {
      useNode = await findNodeTestFiles(path);
    }

    if (useNode) {
      try {
        const verification = await exec(command, args, {
          cwd: path,
          env: environment,
          timeout: packageRequiresPlaywright ? 180_000 : 60_000,
        });
        const fullOutput = `${verification.stdout}\n${verification.stderr}`.trim();
        const testsCount = Number(
          fullOutput.match(/# tests?\s+(\d+)/i)?.[1]
          ?? fullOutput.match(/# pass\s+(\d+)/i)?.[1]
          ?? fullOutput.match(/(\d+)\s+passing\b/i)?.[1]
          ?? fullOutput.match(/tests?\s*:\s*(\d+)/i)?.[1]
          ?? "0",
        );
        const passedCount = Number(
          fullOutput.match(/# pass\s+(\d+)/i)?.[1]
          ?? fullOutput.match(/(\d+)\s+passing\b/i)?.[1]
          ?? fullOutput.match(/Tests\s+(\d+)\s+passed/i)?.[1]
          ?? fullOutput.match(/(\d+)\s+passed(?:\s*\([^)]*\))?/i)?.[1]
          ?? "0",
        );
        const failures = Number(
          fullOutput.match(/# fail\s+(\d+)/i)?.[1]
          ?? fullOutput.match(/(\d+)\s+failing\b/i)?.[1]
          ?? fullOutput.match(/(\d+)\s+failed\b/i)?.[1]
          ?? fullOutput.match(/fail(?:ures?)?\s*:\s*(\d+)/i)?.[1]
          ?? "0",
        );
        const skipped = Number(
          fullOutput.match(/# skip(?:ped)?\s+(\d+)/i)?.[1]
          ?? fullOutput.match(/(\d+)\s+(?:pending|skipped)\b/i)?.[1]
          ?? "0",
        );
        const realCount = testsCount > 0 ? testsCount : passedCount + failures + skipped;
        const commandPassed = command === "npm";
        const nodePassed = commandPassed
          ? (realCount === 0 ? /\b(?:tests?|specs?)\s+(?:passed|pass)\b|\b\d+\s+passed\b/i.test(fullOutput) : failures === 0)
          : realCount > 0 && passedCount > 0 && failures === 0 && passedCount + skipped === realCount;
        const nodeSummary = realCount === 0
          ? "No se ejecutaron pruebas."
          : passedCount === 0 && skipped === realCount
            ? "Todas las pruebas Node fueron omitidas."
            : "";
        runnerOutputs.push(`${fullOutput}\nNode tests: ran=${realCount}, passed=${passedCount}, failures=${failures}, skipped=${skipped}${nodeSummary ? `\n${nodeSummary}` : ""}`.trim());
        runnerCount += realCount;
        if (!nodePassed) runnerPassed = false;
      } catch (error) {
        const failed = error as Error & { stdout?: string; stderr?: string };
        const fullOutput = `${failed.stdout ?? ""}\n${failed.stderr ?? failed.message}`.trim();
        const testsCount = Number(
          fullOutput.match(/# tests?\s+(\d+)/i)?.[1]
          ?? fullOutput.match(/(\d+)\s+passing\b/i)?.[1]
          ?? "0",
        );
        const passedCount = Number(
          fullOutput.match(/# pass\s+(\d+)/i)?.[1]
          ?? fullOutput.match(/(\d+)\s+passing\b/i)?.[1]
          ?? "0",
        );
        const failures = Number(
          fullOutput.match(/# fail\s+(\d+)/i)?.[1]
          ?? fullOutput.match(/(\d+)\s+failing\b/i)?.[1]
          ?? "1",
        );
        const skipped = Number(fullOutput.match(/# skip(?:ped)?\s+(\d+)/i)?.[1] ?? "0");
        const realCount = testsCount > 0 ? testsCount : passedCount + failures + skipped;
        runnerCount += realCount;
        runnerOutputs.push(`${fullOutput}\nNode tests: ran=${realCount}, passed=${passedCount}, failures=${failures}, skipped=${skipped}${realCount === 0 ? "\nNo se ejecutaron pruebas." : ""}`.trim());
        runnerPassed = false;
      }
    }

    if (pythonTests) {
      try {
        const verification = await exec("python3", [
          "-B", "-m", "unittest", ...pythonTestFiles,
        ], {
          cwd: path,
          env: environment,
          timeout: 60_000,
        });
        const fullOutput = `${verification.stdout}\n${verification.stderr}`.trim();
        const ran = Number(fullOutput.match(/Ran\s+(\d+)\s+tests?/i)?.[1] ?? "0");
        const failures = Number(fullOutput.match(/\bfailures=(\d+)/i)?.[1] ?? "0");
        const errors = Number(fullOutput.match(/\berrors=(\d+)/i)?.[1] ?? "0");
        const skipped = Number(fullOutput.match(/\bskipped=(\d+)/i)?.[1] ?? "0");
        const passedCount = ran - failures - errors - skipped;
        const pythonPassed = ran > 0 && passedCount > 0 && failures === 0 && errors === 0;
        const pythonSummary = ran === 0
          ? "No se ejecutaron pruebas."
          : passedCount === 0 && skipped === ran
            ? "Todas las pruebas Python fueron omitidas."
            : "";
        runnerOutputs.push(`${fullOutput}\nPython tests: ran=${ran}, passed=${passedCount}, failures=${failures}, errors=${errors}, skipped=${skipped}${pythonSummary ? `\n${pythonSummary}` : ""}`.trim());
        runnerCount += ran;
        if (!pythonPassed) runnerPassed = false;
      } catch (error) {
        const failed = error as Error & { stdout?: string; stderr?: string };
        const fullOutput = `${failed.stdout ?? ""}\n${failed.stderr ?? failed.message}`.trim();
        const ran = Number(fullOutput.match(/Ran\s+(\d+)\s+tests?/i)?.[1] ?? "0");
        const failures = Number(fullOutput.match(/\bfailures=(\d+)/i)?.[1] ?? "0");
        const errors = Number(fullOutput.match(/\berrors=(\d+)/i)?.[1] ?? "0");
        const skipped = Number(fullOutput.match(/\bskipped=(\d+)/i)?.[1] ?? "0");
        runnerOutputs.push(`${fullOutput}\nPython tests: ran=${ran}, passed=${ran - failures - errors - skipped}, failures=${failures}, errors=${errors}, skipped=${skipped}`.trim());
        runnerPassed = false;
      }
    }

    output = runnerOutputs.join("\n").trim();
    if (runnerCount === 0 && !output.includes("No se ejecutaron pruebas.") && !pythonTests) {
      output = `${output}\nNo se ejecutaron pruebas.`.trim();
    }
    passed = passed && runnerPassed;
  } catch (error) {
    const failed = error as Error & { stdout?: string; stderr?: string };
    output = `${failed.stdout ?? ""}\n${failed.stderr ?? failed.message}`.trim();
    passed = false;
  }
  return {
    passed,
    diff: `${diff.stdout}\n${untracked.stdout}\n${status.stdout}`.trim(),
    output,
  };
}

export async function commitWorktree(path: string, requirementId: string): Promise<string> {
  // A retry after a host failure may already have merged this exact branch.
  const status = await exec("git", ["status", "--porcelain"], { cwd: path });
  {
    const last = await exec("git", ["log", "-1", "--format=%H%n%s"], { cwd: path });
    const [sha, title] = last.stdout.trim().split("\n");
    if (sha && title === `feat: implementar ${requirementId}`) {
      if (status.stdout.trim()) throw new Error("Cambios posteriores al commit aprobado. Revisión requerida.");
      return sha;
    }
  }
  await exec("git", ["add", "-A"], { cwd: path });
  await exec("git", ["-c", "user.name=SDD Local", "-c", "user.email=sdd@localhost",
    "commit", "-q", "-m", `feat: implementar ${requirementId}`], { cwd: path });
  const { stdout } = await exec("git", ["rev-parse", "HEAD"], { cwd: path });
  return stdout.trim();
}

export async function mergeApprovedWorktree(repoRoot: string, branch: string): Promise<void> {
  await exec("git", ["merge", "--ff-only", branch], { cwd: repoRoot });
}

export async function readWorktreeFile(path: string, relativePath: string): Promise<string> {
  return readFile(join(path, relativePath), "utf8");
}

// Use a private index so checking the proposed commit cannot stage a user's files.
export async function proposedTree(path: string): Promise<string> {
  const temp = await mkdtemp(join(tmpdir(), "sdd-tree-"));
  const options = { cwd: path, env: {...process.env, GIT_INDEX_FILE: join(temp, "index")} };
  try {
    await exec("git", ["read-tree", "HEAD"], options);
    await exec("git", ["add", "-A"], options);
    return (await exec("git", ["write-tree"], options)).stdout.trim();
  } finally {
    await rm(temp, {recursive:true,force:true});
  }
}

export async function verifyCommitTree(path: string, commit:string, expected:string) {
  const tree = (await exec("git", ["rev-parse", commit + "^{tree}"], {cwd:path})).stdout.trim();
  if (tree !== expected) throw new Error("El commit difiere del contenido verificado.");
}
