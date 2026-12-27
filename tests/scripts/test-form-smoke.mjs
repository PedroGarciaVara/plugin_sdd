import { chromium } from "playwright";
import { DatabaseSync } from "node:sqlite";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import assert from "node:assert/strict";

const cwd = process.argv[2] || join(import.meta.dirname, "../fixtures/formulario-sqlite");
const home = await mkdtemp(join(tmpdir(), "form-smoke-"));
const file = join(home, "registros.sqlite3");
let child, browser;
async function start() {
  child = spawn("python3", ["-B", "-c",
    'import app, os; s=app.create_server(0,os.environ["DB_PATH"]); print(s.server_port,flush=True); s.serve_forever()'],
    { cwd, env: { PATH: process.env.PATH, HOME: home, DB_PATH: file }, stdio: ["ignore","pipe","inherit"] });
  const lines = createInterface({input: child.stdout});
  const [port] = await Promise.race([once(lines,"line", { signal: AbortSignal.timeout(5000) }),
    once(child,"exit").then(() => { throw Error("Python terminó antes de escuchar"); })]);
  return "http://127.0.0.1:" + Number(port);
}
async function stop() {
  if (child?.exitCode === null && !child.signalCode) {
    const exited = once(child, "exit");
    child.kill();
    await exited;
  }
}
try {
  const base = await start();
  const api = base + "/api/registros";
  const nombre = "<img src=x> Pérez", email = "demo@example.org";
  for (const data of [{nombre:" ",email},{nombre,email:"invalido"}]) {
    const result = await fetch(api,{method:"POST", headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
    assert.equal(result.status,400);
  }
  assert.deepEqual(await (await fetch(api)).json(),[]);
  assert.equal((await fetch(base+"/registros.sqlite3")).status,404);
  browser = await chromium.launch();
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  const save = page.getByRole("button", {name:"Guardar"});
  const alert = page.getByRole("alert");
  await page.goto(base);
  await save.click();
  assert.equal(await page.locator("#nombre:invalid").count(), 1);
  await page.fill("#nombre", "Demo");
  await page.fill("#email", "invalido");
  await save.click();
  assert.equal(await page.locator("#email:invalid").count(), 1);
  await page.fill("#nombre", "   ");
  await page.fill("#email", email);
  const invalid = page.waitForResponse(r => r.url() === api && r.request().method() === "POST");
  await save.click();
  assert.equal((await invalid).status(), 400);
  await alert.waitFor({state:"visible"});
  assert.match(await alert.innerText(), /no valido/i);
  assert.equal(await page.locator("#registros li").count(),0);
  await page.fill("#nombre",nombre);
  await page.fill("#email",email);
  const post = page.waitForResponse(r => r.url() === api && r.request().method() === "POST");
  await page.click("button");
  assert.equal((await post).status(),201);
  async function check() {
    await page.locator("#registros li").waitFor();
    assert.deepEqual(await page.locator("#registros li").allTextContents(),[`1 - ${nombre} - ${email}`]);
    assert.equal(await page.locator("img").count(),0);
  }
  await check();
  assert.equal(await alert.innerText(), "");
  assert.equal(await page.inputValue("#nombre"), "");
  assert.equal(await page.inputValue("#email"), "");
  assert.ok(await save.isEnabled());
  if (process.env.CLOSURE_ROOT) await page.screenshot({path:join(process.env.CLOSURE_ROOT,"form.png")});
  await stop();
  const db = new DatabaseSync(file,{readOnly:true});
  try {
    assert.deepEqual(db.prepare("SELECT id,nombre,email FROM registros").all().map(row=>({...row})),[{id:1,nombre,email}]);
  } finally { db.close(); }
  await page.goto(await start());
  await check();
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({required:true,emailValidity:true,visibleError:true,formReset:true,errors,chromium:browser.version(),invalid:[400,400],created:201,sqliteRows:1,restart:true,literalText:true,dbHttp:404}));
} finally {
  await stop();
  await browser?.close();
  await rm(home,{recursive:true,force:true});
}
