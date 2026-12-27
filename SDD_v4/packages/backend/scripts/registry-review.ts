import { Pool } from "pg";
import { reviseCatalog, type EditorialChange } from "../src/skill-registry/editor.js";

const [action, target, reviewer, reason] = process.argv.slice(2);
const url = process.env.SDD_SKILL_EDITOR_DATABASE_URL;
if (!target || !reviewer || !reason || !url) {
  throw new Error("Configura SDD_SKILL_EDITOR_DATABASE_URL e indica acción, identificador, revisor y motivo.");
}
let change: EditorialChange;
switch (action) {
  case "publish":
  case "revoke":
    change = { action, versionId: target };
    break;
  case "withdraw":
    change = { action, skillId: target };
    break;
  case "restore":
    if (!/^[1-9][0-9]*$/.test(target) || Number(target) > 2147483647) throw new Error("Revisión inválida.");
    change = { action, revision: Number(target) };
    break;
  default:
    throw new Error("Acciones disponibles: publish, withdraw, revoke, restore.");
}
const pool = new Pool({ connectionString: url, connectionTimeoutMillis: 3000 });
try {
  const revision = await reviseCatalog(pool, change, reviewer, reason);
  console.log(JSON.stringify({ revision }));
} catch (error) {
  const code = error && typeof error === "object" && "code" in error ? error.code : null;
  console.error(JSON.stringify({ error: "No se aplicó la revisión.", code }));
  process.exitCode = 1;
} finally {
  await pool.end();
}
