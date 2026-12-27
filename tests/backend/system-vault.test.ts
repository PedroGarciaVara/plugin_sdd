import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { SystemVault } from "../../SDD_v4/credentials/system-vault.js";

test("system vault encrypts records and exposes only metadata in list and save", async () => {
  const directory = await mkdtemp(join(tmpdir(), "sdd-v4-system-vault-"));
  try {
    const vault = new SystemVault(directory);
    const secret = "never-expose-this-secret";
    const saved = await vault.save({
      system: "GitHub",
      kind: "password",
      username: "octocat",
      secret,
      url: "https://github.com",
    });

    assert.deepEqual(Object.keys(saved).sort(), ["id", "kind", "system", "updatedAt", "url"]);
    assert.equal(saved.system, "GitHub");
    assert.equal("username" in saved, false);
    assert.equal("secret" in saved, false);

    const listed = await vault.list();
    assert.equal(listed.length, 1);
    assert.equal("username" in listed[0], false);
    assert.equal("secret" in listed[0], false);

    const complete = await vault.read(saved.id);
    assert.equal(complete?.secret, secret);
    assert.equal(complete?.username, "octocat");

    const encrypted = await readFile(join(directory, "vault.enc"), "utf8");
    assert.equal(encrypted.includes(secret), false);
    assert.equal(encrypted.includes("octocat"), false);
    assert.equal((await stat(join(directory, "vault.key"))).mode & 0o777, 0o600);
    assert.equal((await stat(join(directory, "vault.enc"))).mode & 0o777, 0o600);
    assert.equal((await stat(directory)).mode & 0o777, 0o700);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("system vault validates, rotates, rejects duplicate names, and removes", async () => {
  const directory = await mkdtemp(join(tmpdir(), "sdd-v4-system-vault-"));
  try {
    const vault = new SystemVault(directory);
    await assert.rejects(vault.save({ system: "", kind: "password", username:"test", secret: "x", url: "https://example.com" }));
    await assert.rejects(vault.save({ system: "One", kind: "password", username:"test", secret: "x", url: "http://example.com" }));
    await assert.rejects(vault.save({ system: "One", kind: "password", username:"test", secret: "x", url: "https://user:pass@example.com" }));
    await assert.rejects(vault.save({ system: "One", kind: "password", username:"test", secret: "x", url: "https://example.com?q=1" }));

    const first = await vault.save({ system: "One", kind: "password", username:"test", secret: "first", url: "https://example.com" });
    await assert.rejects(vault.save({ system: "one", kind: "apiKey", secret: "second", url: "https://example.org" }));

    const rotated = await vault.save({
      id: first.id,
      system: "One",
      kind: "apiKey",
      secret: "rotated",
      url: "https://example.org",
    });
    assert.equal(rotated.id, first.id);
    assert.equal((await vault.read(first.id))?.secret, "rotated");
    await assert.rejects(vault.save({ id: randomUUID(), system: "Two", kind: "password", username:"test", secret: "x", url: "https://example.org" }));

    assert.equal(await vault.remove(first.id), true);
    assert.equal(await vault.remove(first.id), false);
    assert.equal(await vault.read(first.id), null);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
