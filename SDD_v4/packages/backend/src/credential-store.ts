import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { factoryConfiguration } from "./factory_software/configuration/index.js";

type EncryptedCredential = {
  version: 1;
  iv: string;
  tag: string;
  ciphertext: string;
};

export class CredentialStore {
  private readonly directory: string;
  private readonly keyPath: string;
  private readonly hostPath: string;

  constructor(directory = factoryConfiguration().credentialDirectory) {
    this.directory = directory;
    this.keyPath = join(directory, "credentials.key");
    this.hostPath = join(directory, "host-database.enc");
  }

  async setHostDatabaseUrl(value: string): Promise<void> {
    if (!/^postgresql\+psycopg:\/\//i.test(value)) {
      throw new Error("La URL del host debe usar postgresql+psycopg://.");
    }
    const key = await this.key();
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(Buffer.from("sdd-v4-host-database"));
    const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
    const payload: EncryptedCredential = {
      version: 1,
      iv: iv.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
      ciphertext: ciphertext.toString("base64"),
    };
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    await writeFile(this.hostPath, JSON.stringify(payload), { mode: 0o600 });
    await chmod(this.hostPath, 0o600);
  }

  async hostDatabaseUrl(): Promise<string | null> {
    try {
      const payload = JSON.parse(await readFile(this.hostPath, "utf8")) as EncryptedCredential;
      if (payload.version !== 1) throw new Error("Formato de credencial V4 no compatible.");
      const key = await this.key();
      const decipher = createDecipheriv(
        "aes-256-gcm",
        key,
        Buffer.from(payload.iv, "base64"),
      );
      decipher.setAAD(Buffer.from("sdd-v4-host-database"));
      decipher.setAuthTag(Buffer.from(payload.tag, "base64"));
      return Buffer.concat([
        decipher.update(Buffer.from(payload.ciphertext, "base64")),
        decipher.final(),
      ]).toString("utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw new Error("No se pudo leer la credencial cifrada de SDD v4.");
    }
  }

  async clearHostDatabaseUrl(): Promise<void> {
    await rm(this.hostPath, { force: true });
  }

  private async key(): Promise<Buffer> {
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    try {
      const existing = await readFile(this.keyPath);
      if (existing.length !== 32) throw new Error("Clave de credencial V4 inválida.");
      return existing;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      const value = randomBytes(32);
      await writeFile(this.keyPath, value, { mode: 0o600, flag: "wx" });
      await chmod(this.keyPath, 0o600);
      return value;
    }
  }
}
