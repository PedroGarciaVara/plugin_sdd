import { DatabaseSync } from "node:sqlite";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import assert from "node:assert/strict";

const cwd = process.argv[2] || join(import.meta.dirname, "../fixtures/formulario-sqlite");
const home = await mkdtemp(join(tmpdir(), "form-api-"));
const file = join(home, "registros.sqlite3");
let child;

async function start() {
  child = spawn("python3", ["-B", "-c",
    'import app, os; s=app.create_server(0, os.environ["DB_PATH"]); print(s.server_port, flush=True); s.serve_forever()'],
    {
      cwd,
      env: {
        PATH: process.env.PATH, HOME: home,
        PYTHONDONTWRITEBYTECODE: "1",
        DB_PATH: file,
      },
      stdio: ["ignore", "pipe", "inherit"],
    });
  const lines = createInterface({ input: child.stdout });
  const [port] = await Promise.race([
    once(lines, "line", { signal: AbortSignal.timeout(5000) }),
    once(child, "exit").then(() => {
      throw Error("Python terminó antes de escuchar");
    }),
  ]);
  lines.close();
  return "http://127.0.0.1:" + Number(port);
}

async function stop() {
  if (child?.exitCode === null && !child.signalCode) {
    const exited = once(child, "exit");
    child.kill();
    await exited;
  }
}

async function jsonFetch(url, options) {
  const response = await fetch(url, options);
  assert.match(response.headers.get("content-type") || "", /^application\/json(?:;|$)/);
  return { response, body: await response.json() };
}

try {
  let base = await start();
  let api = base + "/api/registros";

  const root = await fetch(base + "/");
  assert.equal(root.status, 200);
  assert.match(root.headers.get("content-type") || "", /^text\/html/);

  const initial = await jsonFetch(api);
  assert.equal(initial.response.status, 200);
  assert.deepEqual(initial.body, []);

  const invalidJsonBodies = [
    "",
    "{",
    "\xff",
  ];
  for (const body of invalidJsonBodies) {
    const result = await jsonFetch(api, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });
    assert.equal(result.response.status, 400);
    assert.ok(result.body.error);
  }

  const invalidRecords = [
    null,
    [],
    "cadena",
    42,
    {},
    { nombre: "A" },
    { email: "a@b.c" },
    { nombre: null, email: "a@b.c" },
    { nombre: "A", email: 42 },
    { nombre: " ", email: "a@b.c" },
    { nombre: "A", email: " " },
    { nombre: "A", email: "abc" },
    { nombre: "A", email: "a@@b.c" },
    { nombre: "A", email: "@b.c" },
    { nombre: "A", email: "a@" },
    { nombre: "A", email: "a@bc" },
    { nombre: "A", email: "a@.bc" },
    { nombre: "A", email: "a@bc." },
    { nombre: "A", email: "a b@c.d" },
  ];
  for (const data of invalidRecords) {
    const result = await jsonFetch(api, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    assert.equal(result.response.status, 400);
    assert.ok(result.body.error);
  }

  assert.deepEqual((await jsonFetch(api)).body, []);

  const nombre = "<img src=x onerror=alert(1)> Pérez";
  const email = "demo@example.org";
  const created = await jsonFetch(api, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nombre: "  " + nombre + "  ", email: "  " + email + "  " }),
  });
  assert.equal(created.response.status, 201);
  assert.deepEqual(created.body, { id: 1, nombre, email });

  const duplicate = await jsonFetch(api, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nombre, email }),
  });
  assert.equal(duplicate.response.status, 201);
  assert.deepEqual(duplicate.body, { id: 2, nombre, email });

  const records = await jsonFetch(api);
  assert.equal(records.response.status, 200);
  assert.deepEqual(records.body, [created.body, duplicate.body]);
  assert.equal((await fetch(base + "/registros.sqlite3")).status, 404);

  const db = new DatabaseSync(file, { readOnly: true });
  try {
    assert.deepEqual(
      db.prepare("SELECT id, nombre, email FROM registros ORDER BY id ASC").all()
        .map(row => ({ ...row })),
      [created.body, duplicate.body],
    );
  } finally {
    db.close();
  }

  await stop();
  base = await start();
  api = base + "/api/registros";
  const persisted = await jsonFetch(api);
  assert.equal(persisted.response.status, 200);
  assert.deepEqual(persisted.body, [created.body, duplicate.body]);

  console.log(JSON.stringify({
    invalid: invalidJsonBodies.length + invalidRecords.length,
    created: [201, 201],
    get: 200,
    sqliteRows: 2,
    persistedAfterRestart: true,
    dbHttp: 404,
  }));
} finally {
  await stop();
  await rm(home, { recursive: true, force: true });
}
