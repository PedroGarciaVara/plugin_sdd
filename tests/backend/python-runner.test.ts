import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { verifyWorktree } from "../../SDD_v4/flujo_SDD/adapters/git-adapter.js";

const exec = promisify(execFile);

async function createRepo(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "sdd-v4-python-runner-"));
  await exec("git", ["init", "-q"], { cwd: root });
  await writeFile(join(root, "README.md"), "# temp\n", "utf8");
  await exec("git", ["add", "README.md"], { cwd: root });
  await exec("git", ["-c", "user.name=SDD Local", "-c", "user.email=sdd@localhost", "commit", "-q", "-m", "init"], { cwd: root });
  return root;
}

test("verifyWorktree runs unittest discovery and isolates database credentials", async () => {
  const root = await createRepo();
  await mkdir(join(root, "tests"));
  await writeFile(join(root, "app.py"), "VALUE = 40\n");
  await writeFile(join(root, "tests", "test_app.py"), [
    "import os",
    "import unittest",
    "class AppTest(unittest.TestCase):",
    "    def test_real(self):",
    "        self.assertEqual(40 + 2, 42)",
    "        print('PGHOST=' + (os.environ.get('PGHOST') or ''))",
    "        print('PGPASSWORD=' + (os.environ.get('PGPASSWORD') or ''))",
  ].join("\n"));
  await writeFile(join(root, "change.txt"), "pending", "utf8");

  const previousPgHost = process.env.PGHOST;
  const previousPgPassword = process.env.PGPASSWORD;
  process.env.PGHOST = "private-host";
  process.env.PGPASSWORD = "private-password";
  try {
    const result = await verifyWorktree(root);
    assert.equal(result.passed, true, result.output);
    assert.match(result.output, /Ran 1 test/i);
    assert.match(result.output, /Python tests: ran=1, passed=1, failures=0, errors=0, skipped=0/i);
    assert.match(result.output, /PGHOST=/);
    assert.doesNotMatch(result.output, /PGHOST=private-host/);
    assert.doesNotMatch(result.output, /PGPASSWORD=private-password/);
  } finally {
    if (previousPgHost === undefined) delete process.env.PGHOST;
    else process.env.PGHOST = previousPgHost;
    if (previousPgPassword === undefined) delete process.env.PGPASSWORD;
    else process.env.PGPASSWORD = previousPgPassword;
    await rm(root, { recursive: true, force: true });
  }
});

test("verifyWorktree blocks zero Python tests and all-skipped Python tests", async () => {
  for (const mode of ["zero", "skipped"]) {
    const root = await createRepo();
    await mkdir(join(root, "tests"));
    await writeFile(join(root, "app.py"), "PASS = True\n");
    if (mode === "zero") {
      await writeFile(join(root, "tests", "test_app.py"), "PASS = True\n");
    } else {
      await writeFile(join(root, "tests", "test_app.py"), [
        "import unittest",
        "class AppTest(unittest.TestCase):",
        "    @unittest.skip('not applicable')",
        "    def test_skipped(self):",
        "        self.fail('must not run')",
      ].join("\n"));
    }
    await writeFile(join(root, "change.txt"), "pending", "utf8");
    try {
      const result = await verifyWorktree(root);
      assert.equal(result.passed, false, result.output);
      assert.match(result.output, /Python tests:/);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
});

test("verifyWorktree blocks Python failures", async () => {
  const root = await createRepo();
  await mkdir(join(root, "tests"));
  await writeFile(join(root, "app.py"), "def broken():\n    return False\n");
  await writeFile(join(root, "tests", "test_app.py"), [
    "import unittest",
    "from app import broken",
    "class AppTest(unittest.TestCase):",
    "    def test_real_failure(self):",
    "        self.assertTrue(broken())",
  ].join("\n"));
  await writeFile(join(root, "change.txt"), "pending", "utf8");
  try {
    const result = await verifyWorktree(root);
    assert.equal(result.passed, false, result.output);
    assert.match(result.output, /Python tests:.*failures=1/s);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
