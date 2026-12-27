import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
} from "node:crypto";
import {
  chmod,
  mkdir,
  readFile,
  rename,
  unlink,
  writeFile,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { factoryConfiguration } from "./factory_software/configuration/index.js";

export type SystemVaultKind = "password" | "apiKey" | "xApiKey";

export type SystemVaultMetadata = {
  id: string;
  system: string;
  kind: SystemVaultKind;
  url: string;
  updatedAt: string;
};

export type SystemVaultRecord = SystemVaultMetadata & {
  username?: string;
  secret: string;
};

type VaultSaveInput = {
  id?: string;
  system: string;
  kind: SystemVaultKind;
  username?: string;
  secret: string;
  url: string;
};

type EncryptedVault = {
  version: 1;
  iv: string;
  tag: string;
  ciphertext: string;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BASE64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const AAD = Buffer.from("sdd-v4-system-vault");
const directoryLocks = new Map<string, Promise<void>>();

function invalidInput(): Error {
  return new Error("Datos de la bóveda no válidos.");
}

function vaultFailure(): Error {
  return new Error("No se pudo acceder a la bóveda.");
}

function normalizeName(value: string): string {
  return value.normalize("NFKC").trim().toLowerCase();
}

function decodeBase64(value: unknown): Buffer {
  if (typeof value !== "string" || !BASE64_RE.test(value)) throw vaultFailure();
  const decoded = Buffer.from(value, "base64");
  if (decoded.toString("base64") !== value) throw vaultFailure();
  return decoded;
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

function validateUrl(value: unknown): value is string {
  if (typeof value !== "string"
    || value.length === 0
    || /\s/.test(value)
    || /[?#]/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:"
      && url.hostname.length > 0
      && url.username === ""
      && url.password === ""
      && url.search === ""
      && url.hash === "";
  } catch {
    return false;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function validateStoredRecord(value: unknown): value is SystemVaultRecord {
  if (!isPlainObject(value)) return false;
  const keys = Object.keys(value).sort();
  const expected = value.username === undefined
    ? ["id", "kind", "secret", "system", "updatedAt", "url"]
    : ["id", "kind", "secret", "system", "updatedAt", "url", "username"];
  if (keys.length !== expected.length || keys.some((key, index) => key !== expected[index])) return false;
  if (!isUuid(value.id)) return false;
  if (typeof value.system !== "string" || value.system.trim().length === 0 || value.system !== value.system.trim()) return false;
  if (value.kind !== "password" && value.kind !== "apiKey" && value.kind !== "xApiKey") return false;
  if (typeof value.secret !== "string" || value.secret.trim().length === 0) return false;
  if (!validateUrl(value.url)) return false;
  if (typeof value.updatedAt !== "string"
    || !/^\d{4}-\d{2}-\d{2}T/.test(value.updatedAt)
    || Number.isNaN(Date.parse(value.updatedAt))) return false;
  if (value.username !== undefined
    && (typeof value.username !== "string" || value.username.trim().length === 0 || value.username !== value.username.trim())) return false;
  return true;
}

export class SystemVault {
  readonly directory: string;
  private readonly keyPath: string;
  private readonly vaultPath: string;

  constructor(directory = join(factoryConfiguration().credentialDirectory, "systems")) {
    if (typeof directory !== "string" || directory.trim().length === 0) throw invalidInput();
    this.directory = resolve(directory);
    this.keyPath = join(this.directory, "vault.key");
    this.vaultPath = join(this.directory, "vault.enc");
  }

  async list(): Promise<SystemVaultMetadata[]> {
    return this.serialized(async () => {
      const records = await this.readRecords();
      return records
        .map((record) => this.metadata(record))
        .sort((a, b) => normalizeName(a.system).localeCompare(normalizeName(b.system)));
    });
  }

  async save(input: unknown): Promise<SystemVaultMetadata> {
    return this.serialized(async () => {
      const data = this.validateSaveInput(input);
      const records = await this.readRecords();
      const duplicate = records.find((record) =>
        normalizeName(record.system) === normalizeName(data.system)
        && record.id !== data.id
      );
      if (duplicate) throw new Error("Ya existe una entrada para ese sistema.");

      let record: SystemVaultRecord;
      if (data.id !== undefined) {
        const index = records.findIndex((item) => item.id === data.id);
        if (index < 0) throw new Error("La entrada indicada no existe.");
        record = {
          id: data.id,
          system: data.system,
          kind: data.kind,
          secret: data.secret,
          url: data.url,
          updatedAt: new Date().toISOString(),
          ...(data.username !== undefined ? { username: data.username } : {}),
        };
        records[index] = record;
      } else {
        record = {
          id: randomUUID(),
          system: data.system,
          kind: data.kind,
          secret: data.secret,
          url: data.url,
          updatedAt: new Date().toISOString(),
          ...(data.username !== undefined ? { username: data.username } : {}),
        };
        records.push(record);
      }

      await this.writeRecords(records);
      return this.metadata(record);
    });
  }

  async remove(id: string): Promise<boolean> {
    if (!isUuid(id)) throw invalidInput();
    return this.serialized(async () => {
      const records = await this.readRecords();
      const index = records.findIndex((record) => record.id === id);
      if (index < 0) return false;
      records.splice(index, 1);
      await this.writeRecords(records);
      return true;
    });
  }

  async read(id: string): Promise<SystemVaultRecord | null> {
    if (!isUuid(id)) throw invalidInput();
    return this.serialized(async () => {
      const record = (await this.readRecords()).find((item) => item.id === id);
      if (!record) return null;
      return record.username === undefined
        ? {
            id: record.id,
            system: record.system,
            kind: record.kind,
            secret: record.secret,
            url: record.url,
            updatedAt: record.updatedAt,
          }
        : { ...record };
    });
  }

  private validateSaveInput(input: unknown): VaultSaveInput {
    if (!isPlainObject(input)) throw invalidInput();
    const allowed = new Set(["id", "system", "kind", "username", "secret", "url"]);
    if (Object.keys(input).some((key) => !allowed.has(key))) throw invalidInput();

    const id = input.id;
    if (id !== undefined && !isUuid(id)) throw invalidInput();
    if (typeof input.system !== "string"
      || input.system.trim().length === 0
      || input.system !== input.system.trim()) throw invalidInput();
    if (input.kind !== "password" && input.kind !== "apiKey" && input.kind !== "xApiKey") throw invalidInput();
    if (typeof input.secret !== "string" || input.secret.trim().length === 0) throw invalidInput();
    if (!validateUrl(input.url) || input.url.length > 2048 || input.system.length > 160) throw invalidInput();
    if (input.kind === "password" && (!input.username || typeof input.username !== "string" || input.username.includes(":"))) throw invalidInput();
    if (input.kind !== "password" && (input.username !== undefined || !/^[!-~]+$/.test(input.secret))) throw invalidInput();
    if (input.username !== undefined
      && (typeof input.username !== "string"
        || input.username.trim().length === 0
        || input.username !== input.username.trim())) throw invalidInput();

    return {
      ...(id !== undefined ? { id } : {}),
      system: input.system,
      kind: input.kind,
      secret: input.secret,
      url: input.url,
      ...(input.username !== undefined ? { username: input.username } : {}),
    };
  }

  private metadata(record: SystemVaultRecord): SystemVaultMetadata {
    return {
      id: record.id,
      system: record.system,
      kind: record.kind,
      url: record.url,
      updatedAt: record.updatedAt,
    };
  }

  private async ensureDirectory(): Promise<void> {
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    await chmod(this.directory, 0o700);
  }

  private async key(create = true): Promise<Buffer> {
    await this.ensureDirectory();
    try {
      const existing = await readFile(this.keyPath);
      await chmod(this.keyPath, 0o600);
      if (existing.length !== 32) throw vaultFailure();
      return existing;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        if (error instanceof Error && error.message === vaultFailure().message) throw error;
        throw vaultFailure();
      }
    }

    if (!create) throw vaultFailure();
    const value = randomBytes(32);
    try {
      await writeFile(this.keyPath, value, { mode: 0o600, flag: "wx" });
      await chmod(this.keyPath, 0o600);
      return value;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") {
        const existing = await readFile(this.keyPath);
        await chmod(this.keyPath, 0o600);
        if (existing.length !== 32) throw vaultFailure();
        return existing;
      }
      throw vaultFailure();
    }
  }

  private async readRecords(): Promise<SystemVaultRecord[]> {
    await this.ensureDirectory();
    let encoded: Buffer;
    try {
      encoded = await readFile(this.vaultPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw vaultFailure();
    }
    await chmod(this.vaultPath, 0o600);

    try {
      const payload = JSON.parse(encoded.toString("utf8")) as unknown;
      if (!isPlainObject(payload)
        || payload.version !== 1
        || Object.keys(payload).sort().join(",") !== "ciphertext,iv,tag,version") {
        throw vaultFailure();
      }
      const iv = decodeBase64(payload.iv);
      const tag = decodeBase64(payload.tag);
      const ciphertext = decodeBase64(payload.ciphertext);
      if (iv.length !== 12 || tag.length !== 16) throw vaultFailure();
      const key = await this.key(false);
      const decipher = createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAAD(AAD);
      decipher.setAuthTag(tag);
      const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      const records = JSON.parse(plaintext.toString("utf8")) as unknown;
      if (!Array.isArray(records) || !records.every(validateStoredRecord)) throw vaultFailure();
      const ids = new Set<string>();
      const names = new Set<string>();
      for (const record of records) {
        if (ids.has(record.id) || names.has(normalizeName(record.system))) throw vaultFailure();
        ids.add(record.id);
        names.add(normalizeName(record.system));
      }
      return records;
    } catch {
      throw vaultFailure();
    }
  }

  private async writeRecords(records: SystemVaultRecord[]): Promise<void> {
    await this.ensureDirectory();
    const key = await this.key();
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(AAD);
    const plaintext = Buffer.from(JSON.stringify(records), "utf8");
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const payload: EncryptedVault = {
      version: 1,
      iv: iv.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
      ciphertext: ciphertext.toString("base64"),
    };

    const temporary = join(this.directory, `.vault.enc.${process.pid}.${randomUUID()}.tmp`);
    try {
      await writeFile(temporary, JSON.stringify(payload), { mode: 0o600, flag: "wx" });
      await chmod(temporary, 0o600);
      await rename(temporary, this.vaultPath);
      await chmod(this.vaultPath, 0o600);
    } catch {
      await unlink(temporary).catch(() => undefined);
      throw vaultFailure();
    }
  }

  private async serialized<T>(operation: () => Promise<T>): Promise<T> {
    const directory = this.directory;
    const previous = directoryLocks.get(directory) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolveGate) => {
      release = resolveGate;
    });
    const tail = previous.then(() => gate);
    directoryLocks.set(directory, tail);
    await previous;
    try {
      return await operation();
    } finally {
      release();
      void tail.then(() => {
        if (directoryLocks.get(directory) === tail) directoryLocks.delete(directory);
      });
    }
  }
}
