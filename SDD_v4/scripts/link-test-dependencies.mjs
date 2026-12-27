// Reuse the workspace lockfile when the sibling test suite is present.
import { existsSync } from "node:fs";
import { symlink, realpath } from "node:fs/promises";
import { resolve } from "node:path";

const modules = resolve(import.meta.dirname, "../node_modules");
const tests = resolve(import.meta.dirname, "../../tests");
if (existsSync(resolve(tests, "package.json"))) {
  const target = resolve(tests, "node_modules");
  try {
    await symlink(modules, target, "junction");
  } catch (error) {
    if (error.code !== "EEXIST" || await realpath(target) !== await realpath(modules)) throw error;
  }
}
