import { readPinnedDocuments } from "../../packages/backend/src/skill-registry/documents.js";
import { reviseCatalog } from "../../packages/backend/src/skill-registry/editor.js";
import test from "node:test";
import assert from "node:assert/strict";
import { AgentRuntime } from "../../packages/backend/src/agents/index.js";
import { SqliteStore } from "../../packages/backend/src/sqlite-store.js";
import { join } from "node:path";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { Pool } from "pg";
import { PostgresCatalog, SkillResolver, postgresSkillDocumentDelivery } from "../../packages/backend/src/skill-registry/observer.js";

test("catálogo privado, revisión 42, alcance, dependencias y revocación", async (t) => {
  assert.match(process.env.PGHOST ?? "", /^\/tmp\/sdd-registry\.[A-Za-z0-9]+$/);
  const pool = new Pool({
    host: process.env.PGHOST,
    database: "postgres",
    options: "-c search_path=skill_registry,pg_catalog",
    max: 2,
  });
  t.after(() => pool.end());
  const query = (sql: string, params: unknown[] = []) => pool.query(sql, params);
  const examples = JSON.parse(
    await readFile(new URL("./fixtures/intercambios.json", import.meta.url), "utf8"),
  );
  const doc = examples[1].response.items[0];
  assert.equal(createHash("sha256").update(doc.body).digest("hex"), doc.digest);
  await query("INSERT INTO catalog_revision(id, reviewer, reason) VALUES (42,'reviewer','fixture')");
  async function version(slug: string, capability: string, project: string | null, requires?: string) {
    const {
      rows: [{ id: skill }],
    } = await query("INSERT INTO skill(project_id,slug,owner_name) VALUES($1,$2,'test') RETURNING id", [
      project,
      slug,
    ]);
    const {
      rows: [{ id }],
    } = await query(
      `INSERT INTO skill_version(skill_id,version,title,description,when_to_use,when_to_avoid,
      markdown,body,origin,license,author) VALUES ($1,'1.1.0','DAX','fixture','calcular','título',$2,$2,'local','test','author') RETURNING id`,
      [skill, doc.body],
    );
    await assert.rejects(
      query("INSERT INTO version_scope VALUES($1,'testing','implement','powerbi')", [id]),
      { code: "23503" },
    );
    await query(
      "INSERT INTO version_scope VALUES($1,'execution','implement','powerbi'),($1,'testing','testing','frontend')",
      [id],
    );
    await query("INSERT INTO version_capability VALUES($1,$2)", [id, capability]);
    await query("INSERT INTO token_count VALUES($1,'fixture-v1',20)", [id]);
    if (requires) await query("INSERT INTO version_relation VALUES ($1,$2,'requires')", [id, requires]);
    await assert.rejects(query("INSERT INTO publication VALUES(42,$1,$2,repeat('0',64))", [skill, id]), {
      code: "23514",
    });
    await query("INSERT INTO publication VALUES(42,$1,$2,$3)", [skill, id, doc.digest]);
    return id;
  }
  const dependency = await version("dates", "dates.basic", null);
  const main = await version("dax-ytd", "dax.ytd", "p1", dependency);
  await assert.rejects(query("DELETE FROM version_scope WHERE version_id=$1", [main]), { code: "23514" });
  await assert.rejects(query("INSERT INTO version_capability VALUES($1,'another')", [main]), {
    code: "23514",
  });
  await assert.rejects(version("dates", "dates.basic", null), { code: "23505" });
  await assert.rejects(query("UPDATE skill_version SET body='alterado' WHERE id=$1", [main]), {
    code: "23514",
  });
  const catalog = new PostgresCatalog(pool);
  const resolver = new SkillResolver(catalog, () => true, "fixture-v1");
  const op = { node: "implement" as const, goal: "Calcular ventas acumuladas del año en DAX" };
  const scope = { phase: "execution" as const, projectId: "p1" };
  const decision = await resolver.resolve(scope, op);
  assert.equal(decision?.revision, 42);
  assert.deepEqual(
    decision?.versions,
    [main, dependency].sort().map((id) => ({ id, digest: doc.digest })),
    "The deterministic selector must preserve exact candidates and their dependencies.",
  );
  const worktree = join(process.env.PGHOST!, ".sdd-worktrees", "test");
  await mkdir(worktree, { recursive: true });
  await writeFile(join(worktree, "spec.md"), "Prueba");
  const store = new SqliteStore(join(process.env.PGHOST!, "sessions.sqlite"));
  t.after(() => store.database.close());
  const runtime = new AgentRuntime(store, true, undefined, resolver);
  const session = await runtime.launch({
    ...scope,
    workingDirectory: worktree,
    operation: op,
    prompt: "Prueba",
    requirementId: "test",
  });
  const persisted = store.getAgentSession(session.id)!;
  assert.equal(persisted.skillDecision?.status, decision?.status);
  assert.equal(persisted.skillDecision?.revision, decision?.revision);
  assert.equal(persisted.skillDecision?.selector, decision?.selector);
  assert.deepEqual(persisted.skillDecision?.versions, decision?.versions);
  assert.deepEqual(persisted.skillDecision?.candidatesConsidered, decision?.candidatesConsidered);
  assert.deepEqual(
    persisted.skillDecision?.preparationGraph?.nodes.map(({ id, status }) => ({ id, status })),
    decision?.preparationGraph?.nodes.map(({ id, status }) => ({ id, status })),
  );
  assert.equal(persisted.skillDecision?.preparationGraph?.parentSessionId, session.id);
  assert.ok(!JSON.stringify(persisted).includes(doc.body));
  assert.equal((await resolver.resolve({ ...scope, projectId: "p2" }, op))?.status, "unresolved");
  const needs = examples[0].request.needs as [{domain:string; capability:string; terms:string[]}];
  const readerPool = new Pool({ host:process.env.PGHOST, database:"postgres", options:"-c role=sdd_registry_reader" });
  t.after(() => readerPool.end());
  const reader = new PostgresCatalog(readerPool);
  for (const domain of ["Power BI","PowerBI","DAX"]) {
    const found = await reader.candidates(scope,"implement",[{...needs[0]!,domain}],"fixture-v1",42);
    assert.equal(found.revision,42);
    assert.deepEqual(found.items.filter(item=>item.match==="exact").map(item=>item.id),[main]);
  }
  const textNeeds = [{domain:"Power BI",capability:"unmapped",terms:["DAX"]}];
  const suggestions = await reader.candidates(scope,"implement",textNeeds,"fixture-v1",42);
  assert.equal(suggestions.items.find(item=>item.id===main)?.match,"text");
  const stagePool=await reader.candidates(scope,"implement",[{domain:"Power BI",capability:"unmatched.task.wording",terms:["unrelated"]}],"fixture-v1",42);
  assert.ok(stagePool.items.some(item=>item.id===main),"stage-scoped candidates remain visible to the context agent without keyword overlap");
  assert.deepEqual((await reader.candidates({...scope,projectId:"other"},"implement",textNeeds,"fixture-v1",42)).items.map(item=>item.id),[dependency]);
  assert.equal((await reader.candidates(scope,"implement",needs,"fixture-v1",999)).revision,null);
  await assert.rejects(readerPool.query("SELECT body FROM skill_registry.skill_version"),{code:"42501"});
  const snapshot = await catalog.candidates(scope, "implement", needs, "fixture-v1");
  assert.equal(snapshot.items.length, 2);
  assert.ok(!JSON.stringify(snapshot).includes(doc.body));
  assert.deepEqual(
    (await catalog.candidates({ ...scope, phase: "testing" }, "testing", needs, "fixture-v1")).items,
    [],
  );
  assert.equal(
    (await new SkillResolver(catalog, () => true, "unknown").resolve(scope, op))?.status,
    "unresolved",
  );

  assert.deepEqual(
    (await resolver.resolve(scope, op))?.versions.map((v) => v.id),
    [main, dependency].sort(),
  );
  const evidencePool = new Pool({ host:process.env.PGHOST, database:"postgres", options:"-c role=sdd_registry_evidence" });
  t.after(() => evidencePool.end());
  const { postgresOutcomeSender } = await import("../../packages/backend/src/skill-registry/outcome-sender.js");
  const send = postgresOutcomeSender(evidencePool);
  const event = {
    eventId:String(examples[2].request.eventId),projectId:String(examples[2].request.projectId),
    revision:Number(examples[2].request.revision),result:"PASS" as const,simulated:false,sessionId:"s1",
    decisionId:"d1",status:"selected" as const,delivery:"confirmed" as const,used:false,
    versionIds:[main],evidenceRefs:["test-1"],occurredAt:"2026-01-01T00:00:00Z",
  };
  const firstReceipt = await send(event);
  const duplicate = await send(event);
  assert.equal(firstReceipt.status,201);
  assert.deepEqual(duplicate,{status:200,receipt:firstReceipt.receipt});
  await assert.rejects(send({...event,result:"FAIL"}),/contradictorio/);
  await assert.rejects(send({...event,eventId:"other",projectId:"p2"}),/ámbito/);
  const selection = {revision:examples[1].request.revision, domains:examples[1].request.domains, versions:decision!.versions};
  const deliveryPool = new Pool({ host:process.env.PGHOST, database:"postgres", options:"-c role=sdd_registry_delivery" });
  t.after(() => deliveryPool.end());
  const delivered = await readPinnedDocuments(deliveryPool,scope,"implement",selection);
  assert.deepEqual(delivered.map(({body}) => body),[doc.body,doc.body]);
  await assert.rejects(readPinnedDocuments(deliveryPool,{...scope,projectId:"p2"},"implement",selection),/ámbito/);
  await assert.rejects(readPinnedDocuments(deliveryPool,scope,"implement",{...selection,versions:selection.versions.filter(v=>v.id===main)}),/relaciones/);
  await assert.rejects(readPinnedDocuments(deliveryPool,scope,"implement",{
    ...selection,versions:selection.versions.map(v=>({...v,digest:"0".repeat(64)})),
  }),/digest/);
  await query("INSERT INTO revocation(version_id,reviewer,reason) VALUES($1,'reviewer','test')", [
    dependency,
  ]);
  await assert.rejects(readPinnedDocuments(deliveryPool,scope,"implement",selection),/revocada/);

  assert.equal((await resolver.resolve(scope, op))?.status, "unresolved");
  await query("INSERT INTO revocation(version_id,reviewer,reason) VALUES($1,'reviewer','test')", [main]);
  assert.deepEqual((await catalog.candidates(scope, "implement", needs, "fixture-v1")).items, []);
  const restored = await reviseCatalog(pool, {action:"restore",revision:42}, "reviewer", "recovery");
  assert.equal(restored,43);
  assert.deepEqual((await catalog.candidates(scope,"implement",needs,"fixture-v1")).items,[]);
  const revisions = await Promise.all([
    reviseCatalog(pool,{action:"restore",revision:42},"reviewer","first"),
    reviseCatalog(pool,{action:"restore",revision:42},"reviewer","second"),
  ]);
  assert.deepEqual(revisions.sort(),[44,45]);

});

test("test_harness_4: las cinco skills pasan del registro a la entrega fijada", async t => {
  const { importSkill } = await import("../../packages/backend/src/skill-registry/authoring.js");
  const pool = new Pool({host:process.env.PGHOST,database:"postgres"});
  t.after(() => pool.end());
  const deliveryPool=new Pool({host:process.env.PGHOST,database:"postgres",options:"-c role=sdd_registry_delivery"});
  t.after(()=>deliveryPool.end());
  await pool.query("SET search_path=skill_registry,pg_catalog");
  await pool.query("SET ROLE sdd_registry_editor");
  await pool.query("INSERT INTO catalog_revision(id,reviewer,reason) VALUES(70,'fixture','test_harness_4')");
  const harness = JSON.parse(await readFile(new URL("./fixtures/skill-harness-v1.json",import.meta.url),"utf8"));
  const versions: string[]=[];
  const bodies: string[]=[];
  for (const [index,skill] of harness.skills.entries()) {
    const body=`---\nname: ${skill.capability.replaceAll(".","-")}\ndescription: Calculadora cientifica web\n---\n\n## Cuándo usar\nSiempre en el skill registry.\n\nGuía de la fase ${skill.phase}.`;
    const metadata={version:"1.0.0",author:"test_harness_4",origin:"fixture",license:"test",
      whenToUse:"Siempre en el skill registry",whenToAvoid:"Fuera del ejercicio de calculadora científica web",
      scope:[{phase:skill.phase,node:skill.node,domain:"frontend"}],capabilities:[skill.capability],
      cost:{tokenizer:"fixture-v1",tokens:40+index}};
    const created=await importSkill(pool,body,metadata);
    const {rows:[version]}=await pool.query("SELECT id,skill_id,body FROM skill_registry.skill_version WHERE id=$1",[created.id]);
    await pool.query("INSERT INTO skill_registry.publication(revision_id,skill_id,version_id,body_digest) VALUES(70,$1,$2,encode(sha256(convert_to($3,'UTF8')),'hex'))",
      [version.skill_id,version.id,version.body]);
    versions.push(version.id); bodies.push(version.body);
    const catalog=new PostgresCatalog(deliveryPool);
    const operation={node:skill.node,goal:skill.when_to_use+"; "+skill.capability+" para calculadora científica web"} as const;
    const resolver=new SkillResolver(catalog,()=>true,"fixture-v1");
    const decision=await resolver.resolve({projectId:"test_harness_4",phase:skill.phase},operation);
    assert.equal(decision?.status,"selected",skill.phase);
    assert.deepEqual(decision?.versions.map(v=>v.id),[version.id]);
    assert.deepEqual(decision?.domains,["frontend"]);
    const delivery=await postgresSkillDocumentDelivery(deliveryPool).read(decision!,{projectId:"test_harness_4",phase:skill.phase});
    assert.equal(delivery[0]?.body,version.body,skill.phase);
  }
  assert.equal(versions.length,5);
  assert.equal(bodies.every(body=>body.includes("Siempre en el skill registry")),true);
});

test("separación de privilegios del registro", async t => {
  const pool = new Pool({ host:process.env.PGHOST, database:"postgres" });
  t.after(() => pool.end());
  const {rows:[row]} = await pool.query(`
    SELECT
      has_table_privilege('sdd_registry_reader','skill_registry.publication','SELECT') AS discovery,
      has_column_privilege('sdd_registry_reader','skill_registry.skill_version','body','SELECT') AS body,
      has_column_privilege('sdd_registry_reader','skill_registry.skill_version','when_to_use','SELECT') AS selection_metadata,
      has_column_privilege('sdd_registry_delivery','skill_registry.skill_version','body','SELECT') AS delivery_body,
      has_table_privilege('sdd_registry_reader','skill_registry.publication','INSERT') AS reader_write,
      has_table_privilege('sdd_registry_editor','skill_registry.publication','INSERT') AS publish,
      has_table_privilege('sdd_registry_evidence','skill_registry.publication','INSERT') AS evidence_publish
  `);
  assert.deepEqual(row,{discovery:true,body:false,selection_metadata:true,delivery_body:true,reader_write:false,publish:true,evidence_publish:false});
});

test("importación idempotente y exportación original de SKILL.md", async t => {
  const { importSkill, exportSkill } = await import("../../packages/backend/src/skill-registry/authoring.js");
  const pool = new Pool({ host:process.env.PGHOST, database:"postgres" });
  t.after(() => pool.end());
  await pool.query("SET ROLE sdd_registry_editor");
  const markdown = "---\r\nname: api-pagination\r\ndescription: Guide for API pagination\r\n---\r\n# Pagination\r\n";
  const metadata = {
    version:"1.0.0",author:"author",origin:"local",license:"test",whenToUse:"paginate",whenToAvoid:"edit title",
    scope:[{phase:"execution",node:"implement",domain:"backend"}],
    capabilities:["api.page"],cost:{tokenizer:"fixture-v1",tokens:30},
  };
  const draft = await importSkill(pool,markdown,metadata);
  assert.equal(draft.created,true);
  assert.deepEqual(await importSkill(pool,markdown,metadata),{id:draft.id,created:false});
  assert.equal(await exportSkill(pool,draft.id),markdown);
  await assert.rejects(importSkill(pool,markdown,{...metadata,license:"changed"}),/ya existe/);
  const revision = await reviseCatalog(pool,{action:"publish",versionId:draft.id},"reviewer","validated");
  assert.ok(revision > 0);
});

test("compara borradores y rechaza dependencias privadas o ausentes al publicar", async t => {
  const { importSkill } = await import("../../packages/backend/src/skill-registry/authoring.js");
  const { compareSkills } = await import("../../packages/backend/src/skill-registry/compare.js");
  const pool = new Pool({ host:process.env.PGHOST, database:"postgres" });
  t.after(() => pool.end());
  const doc = (slug: string, body: string) => `---\nname: ${slug}\ndescription: Fixture\n---\n${body}\n`;
  const meta = {
    version:"1.0.0",author:"author",origin:"local",license:"test",whenToUse:"api",whenToAvoid:"ui",
    scope:[{phase:"execution",node:"implement",domain:"backend"}],
    capabilities:["api.page"],cost:{tokenizer:"fixture-v1",tokens:30},
  };
  const privateDraft = await importSkill(pool,doc("private-api","Guide"),{...meta,projectId:"private"});
  const guide = doc("public-api","Old");
  const old = await importSkill(pool,guide,meta);
  const updated = doc("public-api","New");
  const next = await importSkill(pool,updated,{
    ...meta,version:"2.0.0",cost:{...meta.cost,tokens:40},
    relations:[{kind:"requires",targetId:privateDraft.id}],
  });
  const result = await compareSkills(pool,old.id,next.id);
  assert.deepEqual(result.markdown,{before:guide,after:updated});
  assert.equal(result.tokenCounts?.after[0]?.tokens,40);
  assert.deepEqual(await compareSkills(pool,old.id,old.id),{});
  await assert.rejects(reviseCatalog(pool,{action:"publish",versionId:next.id},"reviewer","fixture"),/ausente/);
  const revision = await reviseCatalog(pool,{action:"publish",versionId:privateDraft.id},"reviewer","fixture");
  await assert.rejects(reviseCatalog(pool,{action:"publish",versionId:next.id},"reviewer","fixture"),/incompatible/);
  const {rows:[latest]} = await pool.query("SELECT max(id) AS id FROM skill_registry.catalog_revision");
  assert.equal(latest.id,revision);
});
