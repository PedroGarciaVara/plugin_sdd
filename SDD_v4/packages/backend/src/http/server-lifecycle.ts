import type { FastifyInstance } from "fastify";
import type { McpTraceabilityPort } from "../../../../flujo_SDD/ports/traceability.js";
import type { SqliteStore } from "../infrastructure/sqlite-store.js";

type Closeable = { close(): Promise<void> | void } | null | undefined;
type LifecycleOptions = {
  host: string;
  port: number;
  observation: Closeable;
  outcomes: Closeable;
  mcp: McpTraceabilityPort;
  store: SqliteStore;
};

export async function startServerLifecycle(
  app: FastifyInstance,
  options: LifecycleOptions,
): Promise<void> {
  await app.listen({ host: options.host, port: options.port });
  console.log(`SDD V4 backend listening at http://${options.host}:${options.port}`);
  const shutdown = async () => {
    await app.close();
    await options.observation?.close();
    await options.outcomes?.close();
    await options.mcp.close();
    options.store.database.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
