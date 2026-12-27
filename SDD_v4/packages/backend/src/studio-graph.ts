import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { AgentRuntime } from "./agents/index.js";
import { LocalMcpTraceability } from "./flow_sdd/adapters/in-memory-traceability.js";
import { SqliteStore } from "./sqlite-store.js";
import { buildWorkflowGraph } from "./factory_software/index.js";
import { factoryConfiguration } from "./factory_software/configuration/index.js";

const { studioDataRoot: dataDirectory } = factoryConfiguration();
mkdirSync(dataDirectory, { recursive: true });

const store = new SqliteStore(resolve(dataDirectory, "studio.sqlite"));
const agents = new AgentRuntime(store, true);

export const graph = buildWorkflowGraph(
  store,
  new LocalMcpTraceability(),
  agents,
);
