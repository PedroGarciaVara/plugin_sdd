import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

const major = Number(process.versions.node.split(".")[0]);
const bwrapPath = "/usr/bin/bwrap";
let bubblewrapAvailable = false;
let detail = "";
if (process.platform === "linux" && existsSync(bwrapPath)) {
  const probe = spawnSync(bwrapPath, [
    "--unshare-all", "--unshare-user", "--disable-userns", "--cap-drop", "ALL",
    "--new-session", "--die-with-parent", "--clearenv",
    "/usr/bin/true",
  ], { env: {}, encoding: "utf8", timeout: 5_000 });
  bubblewrapAvailable = probe.status === 0;
  detail = probe.error?.message ?? probe.stderr?.trim() ?? "";
}
console.log(JSON.stringify({
  schemaVersion: 1,
  source: "sdd-v4-local",
  nodeSupported: major === 22,
  gitAvailable: spawnSync("git", ["--version"], { encoding: "utf8" }).status === 0,
  bubblewrapAvailable,
  localFilesystem: true,
  networkRequired: false,
  detail,
}));
