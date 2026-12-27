import { chromium, expect } from "@playwright/test";
import { appendFile, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";

const root = resolve(process.env.CLOSURE_ROOT);
const browser = await chromium.launch();
const page = await browser.newPage({viewport:{width:1440,height:1000}});
const errors = [];
page.on("pageerror", e => errors.push(e.message));
const button = name => page.getByRole("button",{name,exact:true}).first();
const click = name => button(name).click({timeout:15000});
const fill = (name,text) => page.getByLabel(name,{exact:true}).fill(text);
const visible = text => expect(page.getByText(text,{exact:true})).toBeVisible({timeout:120000});
const name = process.env.CLOSURE_UI_NAME || "Formulario navegador";
const path = resolve(root,name);
async function exercise(){
  await page.goto("http://127.0.0.1:"+process.env.SDD_UI_PORT+"/");
  await visible("SSE conectado");
  await click("Crear proyecto");
  await fill("Nombre del proyecto",name);
  await fill("Ruta del proyecto",path);
  await click("Crear y registrar");
  await visible("Proyecto creado desde cero y persistido en SQLite.");
  await expect(page.getByLabel("Proyecto activo").locator("option:checked")).toHaveText(name);
  await fill("Título del requerimiento","REQ UI formulario");
  await fill("Texto del requerimiento","Crear formulario de registro con nombre y email, Python SQLite y HTML JS. Listar tras reiniciar. Validar entradas.");
  await click("Añadir requerimiento");
  await visible("Requerimiento añadido. Valídalo antes de iniciar LangGraph.");
  await click("Validar requerimiento");
  await visible("Validación aprobada. Ya puedes arrancar el flujo SDD.");
  if (process.env.RF16_BROWSER === "1") {
    const checkbox = page.getByRole("checkbox",{name:"Refinamiento experimental por tarea"});
    await expect(checkbox).not.toBeChecked();
    await checkbox.check();
    await click("Iniciar flujo SDD");
    await expect(button("Aprobar SPEC")).toBeVisible({timeout:90000});
    await click("Aprobar SPEC");
    await expect(button("Aprobar plan")).toBeVisible({timeout:90000});
    await click("Aprobar plan");
    await visible("Ampliación pendiente de aprobación en MCP-SDD. Reanuda el flujo tras la decisión del host.");
    await expect(button("Approve & Commit")).toHaveCount(0);
    await expect(button("Iniciar flujo SDD")).toBeEnabled();
    const response = page.waitForResponse(r => r.url().endsWith("/start"));
    await click("Iniciar flujo SDD");
    const result = await response;
    expect(result.status()).toBe(202);
    const started = await result.json();
    expect(started.refinement.status).toBe("waiting");
    const history = page.locator(".refinement-history");
    await expect(history).toContainText("Pendiente");
    for (const label of ["Canvas Req → Test", "LangGraph Studio", "Flujo SDD"]) {
      await click(label);
      await expect(page.locator(".refinement-history")).toContainText("Pendiente");
    }
    await page.screenshot({path:resolve(root,"refinement-pending.png"),fullPage:true});

    const req = started.requirement;
    const args = {decision:"approve",question_id:started.refinement.questionId,
      worktree:req.worktreePath,branch:req.branch,project_id:req.mcpTrace.projectId,
      change_id:req.mcpTrace.changeId,requirement_id:req.id};
    const hostAnswer=JSON.parse(execFileSync(process.env.SDD_HOST_PYTHON,["-B","../tests/copilot-turns/replay_backend.py"],{
      input:JSON.stringify(args),env:{...process.env,EMBEDDING_PROVIDER:"local",
        PYTHONPATH:process.env.SDD_PYTHON_DOMAIN_PATH+":"+root}}));
    await click("Iniciar flujo SDD");
    await expect(button("Approve & Commit")).toBeVisible({timeout:90000});
    await expect(history).toContainText("Turno 1");
    await expect(history).toContainText("Turno 2");
    await expect(history).toContainText("Hallazgos");
    await expect(history).toContainText("Aprobada");
    await expect(history).toContainText(`Versión ${hostAnswer.spec_version}`);
    await page.screenshot({path:resolve(root,"refinement-approved.png"),fullPage:true});
    await click("Approve & Commit");
    await expect(button("Aceptar validación final & Archivar")).toBeEnabled({timeout:120000});
    await click("Aceptar validación final & Archivar");
    await visible("Archivado en MCP-SDD");
    await page.reload();
    await page.getByLabel("Proyecto activo").selectOption({label:name});
    await visible("Archivado en MCP-SDD");
    await expect(page.locator(".refinement-history")).toContainText("Turno 1");
    await expect(page.locator(".refinement-history")).toContainText("Turno 2");
    await expect(page.locator(".refinement-history")).toContainText("Hallazgos");
    await expect(page.locator(".refinement-history")).toContainText("Aprobada");
    await expect(page.locator(".refinement-history")).toContainText(`Versión ${hostAnswer.spec_version}`);
    await page.screenshot({path:resolve(root,"refinement-reloaded.png"),fullPage:true});
    const approvedText=await history.innerText();
    for (const [label,file] of [["Canvas Req → Test","canvas"],["LangGraph Studio","langgraph"]]) {
      await click(label);
      await expect(history).toContainText("Aprobada");
      await expect(history).toHaveText(approvedText,{useInnerText:true});
      await expect(history).toContainText("No hay política de duplicados");
      await expect(history).toContainText("identificadores distintos");
      await history.screenshot({path:resolve(root,"refinement-"+file+".png")});
    }
    await click("Flujo SDD");
    execFileSync(process.execPath,["../tests/scripts/test-form-smoke.mjs",path],{stdio:"inherit"});
    await expect(button("Approve & Commit")).toHaveCount(0);
    expect(errors).toEqual([]);
    console.log(JSON.stringify({name,mode:"refinement",approved:true,archivedAfterReload:true,errors}));
    return;
  }
  await click("Iniciar flujo SDD");
  await expect(button("Aprobar SPEC")).toBeVisible({timeout:90000});
  await click("Aprobar SPEC");
  await expect(button("Aprobar plan")).toBeVisible({timeout:90000});
  await click("Aprobar plan");
  await expect(button("Approve & Commit")).toBeVisible({timeout:90000});
  const approvalResponse = page.waitForResponse(response =>
    response.request().method() === "POST" && /\/api\/requirements\/[^/]+\/approve$/.test(response.url()));
  await click("Approve & Commit");
  const approval = await approvalResponse;
  const requirementId = new URL(approval.url()).pathname.split("/").at(-2);
  await expect.poll(async () => {
    const response = await page.request.get(new URL(`/api/requirements/${requirementId}`, page.url()).toString());
    return (await response.json()).requirement.status;
  }, {timeout:120000}).toBe("completed");
  const html = resolve(path, "index.html");
  const original = await readFile(html);
  try {
    await appendFile(html, "<!-- cambio pendiente de verificar -->");
    await click("Aceptar validación final & Archivar");
    await expect(page.getByText(/El repositorio difiere del commit aprobado/)).toBeVisible({timeout:15000});
    await expect(button("Aceptar validación final & Archivar")).toBeEnabled();
  } finally { await writeFile(html, original); }
  await click("Aceptar validación final & Archivar");
  await visible("Archivado en MCP-SDD");
  await expect(button("Aceptar validación final & Archivar")).toHaveCount(0);
  await click("Canvas Req → Test");
  await expect(page.locator(".canvas-item .badge.done")).toHaveCount(3,{timeout:15000});
  await page.screenshot({path:resolve(root,"canvas.png"),fullPage:true});
  await click("Flujo SDD");
  await page.reload();
  await page.getByLabel("Proyecto activo").selectOption({label:name});
  await visible("Archivado en MCP-SDD");
  await expect(button("Aceptar validación final & Archivar")).toHaveCount(0);
  expect(errors).toEqual([]);
  console.log(JSON.stringify({name,browser:browser.version(),done:3,staleCommitRejected:true,archivedAfterReload:true,errors}));
  execFileSync(process.execPath,["../tests/scripts/test-form-smoke.mjs",path],{stdio:"inherit"});
}
try { await exercise(); } catch(e) {
  console.error((await page.locator("body").innerText()).slice(0,900));
  await page.screenshot({path:resolve(root,"failure.png")});
  throw e;
}
finally { await browser.close(); }
