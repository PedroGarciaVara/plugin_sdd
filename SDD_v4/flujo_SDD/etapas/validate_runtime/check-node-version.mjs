const major = Number(process.versions.node.split(".")[0]);
const result = {
  schemaVersion: 1,
  source: "sdd-v4-local",
  node: process.version,
  major,
  supported: major === 22,
};
console.log(JSON.stringify(result));
process.exitCode = result.supported ? 0 : 1;
