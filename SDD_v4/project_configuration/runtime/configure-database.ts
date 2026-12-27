import { text } from "node:stream/consumers";
import { Client } from "pg";
import { CredentialStore } from "../../credentials/credential-store.js";
import { postgresConnectionString } from "../../mcp_sdd/adapters/postgres-repository-support.js";
import { factoryConfiguration } from "./index.js";

async function configureDatabase() {
  const config = factoryConfiguration();
  const input = config.mcpSdd.databaseUrl ?? (process.stdin.isTTY ? "" : (await text(process.stdin)).trim());
  const url = input.replace(/^postgres(?:ql)?:\/\//i, "postgresql+psycopg://");
  if (!url.startsWith("postgresql+psycopg://")) {
    throw new Error("Proporciona la URL PostgreSQL de ejecución mediante DATABASE_URL o la entrada estándar.");
  }
  try {
    const client = new Client({ connectionString: postgresConnectionString(url), connectionTimeoutMillis: 5000 });
    try {
      await client.connect();
      const { rows } = await client.query(`
        SELECT current_database() = 'mcp_sdd'
          AND current_user = 'mcp_sdd_mcp'
          AND has_table_privilege('core.project', 'INSERT')
          AND NOT has_table_privilege('core.human_validation_event', 'INSERT') AS allowed
      `);
      if (!rows[0]?.allowed) throw new Error();
      await client.query("SELECT 1 FROM core.project LIMIT 1");
    } finally {
      await client.end();
    }
  } catch {
    throw new Error("Comprueba la conexión a mcp_sdd y los permisos del rol de ejecución mcp_sdd_mcp.");
  }
  await new CredentialStore(config.credentialDirectory).setRuntimeDatabaseUrl(url);
  console.log("Conexión de ejecución verificada y cifrada. Reinicia SDD v4.");
}

configureDatabase().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
