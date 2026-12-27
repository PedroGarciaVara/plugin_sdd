import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { AgentRuntime } from "../../agent_session/index.js";
import { LocalMcpTraceability } from "../adapters/in-memory-traceability.js";
import { SqliteStore } from "../../packages/backend/src/infrastructure/sqlite-store.js";
import { buildWorkflowGraph } from "./workflow-graph.js";
import { factoryConfiguration } from "../../project_configuration/runtime/index.js";

const { studioDataRoot: dataDirectory } = factoryConfiguration();
mkdirSync(dataDirectory, { recursive: true });

const store = new SqliteStore(resolve(dataDirectory, "studio.sqlite"));
const agents = new AgentRuntime(store, true);

export const graph = buildWorkflowGraph(
  store,
  new LocalMcpTraceability(),
  agents,
);
