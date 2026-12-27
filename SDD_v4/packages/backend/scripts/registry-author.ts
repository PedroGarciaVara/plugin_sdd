import { compareSkills } from "../src/skill-registry/compare.js";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { exportSkill, importSkill } from "../src/skill-registry/authoring.js";

const [action, source, metadata] = process.argv.slice(2);
const url = process.env.SDD_SKILL_EDITOR_DATABASE_URL;
if (!url || !source || (action !== "export" && (!(action === "import" || action === "compare") || !metadata))) {
  throw new Error("Configura SDD_SKILL_EDITOR_DATABASE_URL y usa import SKILL.md metadatos.json export ID o compare ID_ANTERIOR ID_NUEVO.");
}
const pool = new Pool({ connectionString: url, connectionTimeoutMillis: 3000 });
try {
  if (action === "export") process.stdout.write(await exportSkill(pool, source));
  else if (action === "compare") console.log(JSON.stringify(await compareSkills(pool, source, metadata!), null, 2));
  else console.log(JSON.stringify(await importSkill(pool, await readFile(source,"utf8"),
    JSON.parse(await readFile(metadata!,"utf8")))));
} catch (error) {
  console.error(error instanceof Error && !("code" in error) ? error.message : "Falló la operación de autoría.");
  process.exitCode = 1;
} finally {
  await pool.end();
}
