import { Pool } from "pg";
import { importSkill } from "../../packages/backend/src/skill-registry/authoring.js";
import { readFile, writeFile } from "node:fs/promises";

const databaseUrl=process.env.SDD_REAL_SKILL_ADMIN_URL;
const manifestPath=process.env.SDD_REAL_SKILL_SEED_MANIFEST;
if(!databaseUrl||!manifestPath)throw new Error("Falta la configuración PostgreSQL de la prueba real.");
const fixture=JSON.parse(await readFile(new URL("../skill-registry/fixtures/skill-harness-v1.json",import.meta.url),"utf8")) as {
  skills:Array<{phase:string;node:string;capability:string;when_to_use:string}>;
};
const pool=new Pool({connectionString:databaseUrl});
try {
  await pool.query("SET search_path=skill_registry,pg_catalog");
  await pool.query("INSERT INTO catalog_revision(id,reviewer,reason) VALUES(70,'real-e2e','test_harness_4 Copilot integration')");
  const manifest:Record<string,string>={};
  for(const skill of fixture.skills) {
    const marker=`SKILLREGISTRY_${skill.phase.toUpperCase()}`;
    const name=`test-harness-4-${skill.phase}`;
    const phaseGuidance=skill.phase==="testing"
      ? "Limita la suite del proyecto a archivos propios de tests/ con extensión .test.js; excluye completamente .sdd-agent/, node_modules y cachés. Las pruebas deben importar exactamente ../src/calculator.js desde tests/calculator.test.js y cubrir el módulo de cálculo existente. Comprueba interacciones de UI con Playwright desde una configuración explícita, sin usar un glob que explore node_modules. Los botones de función insertan expresiones equilibradas: al introducir 9 en raíz, se espera sqrt(9)."
      : skill.phase==="planning"
        ? "Organiza este ejercicio pequeño en un máximo de tres tareas cohesionadas: lógica y base del proyecto; interfaz accesible y teclado; pruebas automatizadas y documentación. Incluye como contrato que ejecución cree package.json, src/calculator.js y src/index.html antes de pruebas. Agrupa por capacidad, no por archivo, y conserva criterios de aceptación concretos."
        : skill.phase==="execution"
          ? "Entrega el producto funcionando, no solo el plan y las pruebas. Antes de cerrar ejecución, comprueba que existen package.json, src/calculator.js, src/index.html y README.md; implementa el parser/tokenizer, funciones científicas y la interfaz accesible. En cada bucle del tokenizer, comprueba i < input.length antes de pasar input[i] a una expresión regular: RegExp.test(undefined) puede coincidir con la palabra 'undefined'. Incluye una prueba de rechazo de 1e3 que termine como error de sintaxis, sin colgar el proceso."
        : "Mantén los criterios de aceptación y el comportamiento de las etapas vecinas coherentes.";
    const id=await importSkill(pool,`---\nname: ${name}\ndescription: Guía calculadora cientifica web para la etapa ${skill.phase}\n---\n\n## Uso\n${skill.when_to_use}.\n\n${phaseGuidance}\n\nPara el ejercicio test_harness_4, incluye en el artefacto de esta etapa el marcador exacto ${marker} seguido del ID de esta versión sin guiones. Mantén el resto de la tarea y su calidad.`,{
      version:"1.0.0",author:"test_harness_4",origin:"fixture",license:"test",
      whenToUse:skill.when_to_use,whenToAvoid:"No utilizar fuera de la etapa y ejercicio indicados.",
      scope:[{phase:skill.phase,node:skill.node,domain:"frontend"}],capabilities:[skill.capability],
      cost:{tokenizer:"fixture-v1",tokens:48},
    });
    const row=(await pool.query<{skill_id:string;id:string;body:string}>(
      "SELECT id,skill_id,body FROM skill_version WHERE id=$1",[id.id])).rows[0]!;
    await pool.query("INSERT INTO publication(revision_id,skill_id,version_id,body_digest) VALUES(70,$1,$2,encode(sha256(convert_to($3,'UTF8')),'hex'))",
      [row.skill_id,row.id,row.body]);
    manifest[skill.phase]=row.id;
    const {rows:[current]}=await pool.query<{body:string}>("SELECT body FROM skill_version WHERE id=$1",[row.id]);
    if(!current.body.includes(marker))throw new Error(`La skill ${skill.phase} carece de marcador.`);
    console.log(`${skill.phase}: ${row.id} ${marker}`);
  }
  await writeFile(manifestPath,JSON.stringify(manifest,null,2));
} finally { await pool.end(); }
