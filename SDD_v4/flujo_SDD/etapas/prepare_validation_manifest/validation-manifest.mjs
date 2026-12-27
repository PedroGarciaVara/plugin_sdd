import { createHash } from "node:crypto";

const encoded = process.argv[2] ?? "";
const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
if (!payload || typeof payload !== "object" || !payload.requirementId
  || typeof payload.specification !== "string" || typeof payload.plan !== "string") {
  throw new Error("Manifest input inválido");
}
const content = JSON.stringify(payload);
console.log(JSON.stringify({
  schemaVersion: 1,
  source: "sdd-v4-local",
  id: payload.requirementId,
  sha256: createHash("sha256").update(content).digest("hex"),
  entries: ["spec.md", "task_plan.md"],
}));
