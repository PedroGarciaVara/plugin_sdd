import assert from "node:assert/strict";
import { copyFile, readFile, rm, stat } from "node:fs/promises";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { CredentialStore } from "../../SDD_v4/credentials/credential-store.js";
import { factoryConfiguration, resolveRuntimeDatabase } from "../../SDD_v4/project_configuration/runtime/index.js";
import { McpSddTraceability } from "../../SDD_v4/mcp_sdd/index.js";

test("V4 credential store encrypts and reloads the host URL", async () => {
  const directory = await mkdtemp(join(tmpdir(), "sdd-v4-credentials-"));
  const previous = process.env.SDD_CREDENTIAL_DIR;
  process.env.SDD_CREDENTIAL_DIR = directory;
  try {
    const store = new CredentialStore();
    const secret = "postgresql+psycopg://host-role:local@127.0.0.1/sdd";
    await store.setHostDatabaseUrl(secret);
    assert.equal(await store.hostDatabaseUrl(), secret);
    const encrypted = await readFile(join(directory, "host-database.enc"), "utf8");
    assert.equal(encrypted.includes(secret), false);
    assert.equal(encrypted.includes("host-role"), false);
    const keyMode = (await stat(join(directory, "credentials.key"))).mode & 0o777;
    const credentialMode = (await stat(join(directory, "host-database.enc"))).mode & 0o777;
    assert.equal(keyMode, 0o600);
    assert.equal(credentialMode, 0o600);
    await store.clearHostDatabaseUrl();
    assert.equal(await store.hostDatabaseUrl(), null);
  } finally {
    if (previous === undefined) delete process.env.SDD_CREDENTIAL_DIR;
    else process.env.SDD_CREDENTIAL_DIR = previous;
    await rm(directory, { recursive: true, force: true });
  }
});

test("the internal domain reloads its encrypted runtime URL independently of host approval", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "sdd-runtime-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = new CredentialStore(directory);
  const url = "postgresql+psycopg://execution:secret@localhost/mcp_sdd";
  await store.setRuntimeDatabaseUrl(url);
  await store.clearHostDatabaseUrl();
  const file = join(directory, "runtime-database.enc");
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  assert.ok(!(await readFile(file, "utf8")).includes("secret"));
  const config = await resolveRuntimeDatabase(factoryConfiguration({}), new CredentialStore(directory));
  assert.equal(config.mcpSdd.databaseUrl, url);
  assert.equal(config.runtime.executionDatabaseUrl, url);
  assert.equal(config.mcpSdd.hostDatabaseUrl, undefined);
  await copyFile(file, join(directory, "host-database.enc"));
  await assert.rejects(store.hostDatabaseUrl(), /credencial cifrada/);
});

test("explicit configuration and tests never read the saved runtime secret", async () => {
  const credentials = { runtimeDatabaseUrl: async () => assert.fail("unexpected credential read") };
  for (const env of [{ DATABASE_URL: "postgresql://localhost/db" }, { SDD_MCP_TEST_MODE: "1" }]) {
    const config = factoryConfiguration(env);
    assert.equal(await resolveRuntimeDatabase(config, credentials), config);
  }
});

test("an unconfigured installation reports a blocked internal domain without a fake database", async () => {
  const domain = new McpSddTraceability({ processEnvironment: {} });
  const health = await domain.health();
  assert.equal(health.healthy, false);
  assert.match(health.detail, /database:configure/);
  assert.equal(domain.hostApprovalReady, false);
  await domain.close();
});
