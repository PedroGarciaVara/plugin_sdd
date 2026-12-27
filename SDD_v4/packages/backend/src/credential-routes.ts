import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { isIP } from "node:net";
import { join } from "node:path";
import ipaddr from "ipaddr.js";
import type { FastifyInstance } from "fastify";
import {
  factoryConfiguration,
  type FactoryConfiguration,
} from "./factory_software/configuration/index.js";
import { SystemVault, type SystemVaultRecord } from "./system-vault.js";

export function authHeaders(record: SystemVaultRecord): Record<string,string> {
  if (record.kind === "xApiKey") return {"X-API-Key":record.secret};
  if (record.kind === "apiKey") return {Authorization:`Bearer ${record.secret}`};
  return {Authorization:"Basic " + Buffer.from(`${record.username}:${record.secret}`).toString("base64")};
}

// Resolve once, reject private and special addresses, and connect only to the
// validated IP. HTTPS still checks the certificate against the original host.
export async function checkCredential(record: SystemVaultRecord) {
  const url = new URL(record.url);
  if (url.protocol !== "https:" || url.port || isIP(url.hostname.replace(/^\[|\]$/g, ""))) throw Error();
  const answers = await lookup(url.hostname, { all: true, family: 4 });
  const first = answers[0];
  if (!first || answers.some(({address}) => ipaddr.parse(address).range() !== "unicast")) throw Error();
  return new Promise<{ok:boolean; status:number}>((resolve, reject) => {
    const req = request({
      hostname: first.address, servername: url.hostname, path: url.pathname,
      method: "GET", agent: false, rejectUnauthorized: true, signal: AbortSignal.timeout(8000),
      headers: { Host: url.hostname, ...authHeaders(record) },
    }, response => {
      const status = response.statusCode ?? 0;
      response.destroy();
      resolve({ok: status >= 200 && status < 300, status});
    });
    req.on("error", reject);
    req.end();
  });
}

export async function credentialRoutes(app: FastifyInstance, options: {
  testRoot?: string;
  credentialDirectory?: string;
  uiPort?: number;
  port?: number;
  configuration?: Pick<FactoryConfiguration, "credentialDirectory" | "uiPort" | "port">;
}) {
  const configuration = options.configuration ?? factoryConfiguration();
  const base = options.testRoot
    ?? options.credentialDirectory
    ?? configuration.credentialDirectory;
  const vault = new SystemVault(join(base, "systems"));
  app.addHook("onRequest", async (req, reply) => {
    reply.header("Cache-Control", "no-store");
    const origin = req.headers.origin;
    const ui = `http://127.0.0.1:${options.uiPort ?? configuration.uiPort}`;
    const backend = `http://127.0.0.1:${options.port ?? configuration.port}`;
    if ((origin && origin !== ui && origin !== backend) ||
        !/^127\.0\.0\.1(:\d+)?$/.test(req.headers.host ?? "")) {
      return reply.code(403).send({error:"Usa la aplicación local para administrar credenciales."});
    }
  });
  app.setErrorHandler((_error, _request, reply) => {
    reply.code(400).send({error:"Comprueba el sistema, el tipo de credencial, la URL y los permisos del almacén."});
  });
  app.get("/api/credentials", async () => ({ credentials: await vault.list() }));
  app.post("/api/credentials", { bodyLimit: 32768 }, async (req, reply) => {
    const body = req.body as Partial<SystemVaultRecord>;
    if (body?.kind === "password" && (!body.username?.trim() || body.username.includes(":"))) {
      return reply.code(400).send({error:"Introduce un usuario válido sin dos puntos."});
    }
    if ((body?.kind === "apiKey" || body?.kind === "xApiKey") && (body.username !== undefined || !/^[!-~]+$/.test(body.secret ?? ""))) {
      return reply.code(400).send({error:"Indica una API key sin espacios ni nombre de usuario."});
    }
    return {credential: await vault.save(req.body)};
  });
  app.delete("/api/credentials/:id", async (req, reply) => {
    const {id} = req.params as {id:string};
    const record = await vault.read(id);
    if (!record) return reply.code(404).send({error:"Credencial no encontrada."});
    if ((req.body as {confirmName?:string})?.confirmName !== record.system) {
      return reply.code(409).send({error:"Confirma el nombre exacto del sistema."});
    }
    return {removed: await vault.remove(id)};
  });
  app.post("/api/credentials/:id/check", async (req, reply) => {
    const record = await vault.read((req.params as {id:string}).id);
    if (!record) return reply.code(404).send({error:"Credencial no encontrada."});
    if ((req.body as {confirmUrl?:string})?.confirmUrl !== record.url) {
      return reply.code(409).send({error:"Confirma la URL exacta antes de enviar la credencial."});
    }
    try {
      return await checkCredential(record);
    } catch {
      return reply.code(502).send({error:"No se pudo consultar el servicio. Usa un dominio HTTPS público con IPv4 y puerto 443."});
    }
  });
}
