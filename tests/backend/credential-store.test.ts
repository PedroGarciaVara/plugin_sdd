import assert from "node:assert/strict";
import { readFile, rm, stat } from "node:fs/promises";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { CredentialStore } from "../../SDD_v4/credentials/credential-store.js";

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
