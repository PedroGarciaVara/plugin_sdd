import { existsSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(process.argv[2] ?? "");
if (!root || !existsSync(root) || !statSync(root).isDirectory()) {
  throw new Error("Worktree inválido");
}
const required = ["spec.md", "task_plan.md", "test-results.md"];
const missing = required.filter(entry => {
  const path = join(root, entry);
  return !existsSync(path) || !statSync(path).isFile() || !statSync(path).size;
});
let sourceModule = false;
let testModule = false;
const forbidden = [];
function scan(path, insideTests = false) {
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    if ([".git", "node_modules", ".sdd-worktrees", ".sdd-agent"].includes(entry.name)) continue;
    const full = join(path, entry.name);
    if (entry.isDirectory()) {
      scan(full, insideTests || /^(tests?|__tests__)$/.test(entry.name));
    } else if (entry.isFile()) {
      if (/\.(vsix|tar|tgz|zip)$/.test(entry.name)) forbidden.push(full.slice(root.length + 1));
      if (!/\.(?:[cm]?[jt]sx?|py)$/i.test(entry.name)) continue;
      if (insideTests || /^test_[^/]*\.py$/i.test(entry.name) || /(^|[.-])(test|spec)([.-]|$)/.test(entry.name)) testModule = true;
      else sourceModule = true;
    }
  }
}
scan(root);
if (!testModule) missing.push("tests");
if (!sourceModule) missing.push("application source module");
console.log(JSON.stringify({
  schemaVersion: 1,
  source: "sdd-v4-local",
  valid: missing.length === 0 && forbidden.length === 0,
  missing,
  forbidden,
  checked: required.length + 2,
}));
process.exitCode = missing.length === 0 && forbidden.length === 0 ? 0 : 1;
