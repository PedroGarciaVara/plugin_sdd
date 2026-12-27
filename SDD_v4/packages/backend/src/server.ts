import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import cors from "@fastify/cors";
import Fastify from "fastify";
import { AgentRuntime } from "./agents/index.js";
import { PythonRefinementRuntime } from "./agents/adapters/refinement/runtime.js";
import { credentialRoutes } from "./credential-routes.js";
import { CredentialStore } from "./credential-store.js";
import { EventBus } from "./event-bus.js";
import { McpSddTraceability } from "./mcp_sdd/index.js";
import { LocalMcpTraceability } from "./flow_sdd/adapters/in-memory-traceability.js";
import { registerIncrementRoutes } from "./flow_sdd/http/increment-routes.js";
import {
  registerRequirementRoutes,
} from "./flow_sdd/http/requirement-routes.js";
import { registerRequirementReviewRoutes } from "./flow_sdd/http/requirement-review-routes.js";
import { registerWorkflowEventRoutes } from "./flow_sdd/http/workflow-event-routes.js";
import { registerCatalogRoutes } from "./factory_software/http/catalog-routes.js";
import { registerMutationLocks } from "./factory_software/http/mutation-locks.js";
import { registerObservabilityRoutes } from "./factory_software/http/observability-routes.js";
import { registerProjectRoutes } from "./factory_software/http/project-routes.js";
import { registerRuntimeRoutes } from "./factory_software/http/runtime-routes.js";
import { startServerLifecycle } from "./factory_software/http/server-lifecycle.js";
import {
  clearResumeEventToken,
  factoryConfiguration,
} from "./factory_software/configuration/index.js";
import { buildWorkflowGraph } from "./factory_software/index.js";
import { checkClosure } from "./factory_software/orchestration/release-closure.js";
import { Command } from "@langchain/langgraph";
import type { GraphState } from "@sdd-v4/domain";
import type { SddWorkflowGraphPort } from "./flow_sdd/ports/workflow-graph.js";
import { IncrementStore } from "./increment-store.js";
import { SqliteStore } from "./sqlite-store.js";
import { ignoreWorktreeDirectory } from "./git-adapter.js";
import {
  configureObservation,
  configureOutcomes,
} from "./skill-registry/index.js";
import {
  registerRequirement,
} from "./flow_sdd/application/requirement-registration.js";
import { SqliteResumeLease } from "./flow_sdd/adapters/sqlite-resume-lease.js";

const factory = factoryConfiguration();
const observation = configureObservation({ ...factory.environment });
const outcomes = configureOutcomes({ ...factory.environment }, factory.dataRoot);
const store = new SqliteStore(resolve(factory.dataRoot, "sdd-v4.sqlite"));
const increments = new IncrementStore(store.database);
const resumeLeases = new SqliteResumeLease(store.database, 2 * 60 * 60 * 1000);
const events = new EventBus();
store.onEvent = (event) => events.publish(event);
const credentials = new CredentialStore(factory.credentialDirectory);
const mcp = factory.testMode
  ? new LocalMcpTraceability()
  : new McpSddTraceability(factory.mcpSdd);
const savedHostDatabaseUrl = mcp.mode === "test" || factory.mcpSdd.hostDatabaseUrl
  ? null
  : await credentials.hostDatabaseUrl();
if (savedHostDatabaseUrl) {
  try {
    await mcp.testHostDatabase(savedHostDatabaseUrl);
  } catch {
    mcp.clearHostDatabase();
  }
}
const agents = new AgentRuntime(
  store,
  factory.agentRuntime === "fixture",
  { configuration: factory.runtime },
  observation?.resolver,
  outcomes?.record,
  observation?.delivery,
);
const agentRuntimeMode = factory.agentRuntime;
const graph = buildWorkflowGraph(
  store,
  mcp,
  agents,
  mcp instanceof McpSddTraceability
    ? new PythonRefinementRuntime(() => mcp.refinementHostDatabaseUrl)
    : undefined,
);
const workflowPort: SddWorkflowGraphPort = {
  start: (state, config) => graph.invoke(state, config),
  resumeApproval: (approved, feedback, config) => graph.invoke(
    new Command({ resume: { approved, ...(feedback ? { feedback } : {}) } }),
    config,
  ),
  getState: async (config) => {
    const snapshot = await graph.getState(config);
    return {
      values: snapshot.values as Partial<GraphState>,
      next: snapshot.next,
      tasks: snapshot.tasks.map((task) => ({ interrupts: task.interrupts })),
    };
  },
};
const resumeEventToken = factory.resumeEventToken;
clearResumeEventToken();
const app = Fastify({ logger: false });

await mkdir(factory.dataRoot, { recursive: true });
await app.register(cors, {
  methods: ["GET", "POST", "PUT", "DELETE"],
  origin: /^http:\/\/127\.0\.0\.1:\d+$/,
});
await app.register(credentialRoutes, {
  configuration: factory,
  credentialDirectory: factory.credentialDirectory,
  uiPort: factory.uiPort,
  port: factory.port,
  ...(mcp.mode === "test" ? { testRoot: resolve(factory.dataRoot, "credentials") } : {}),
});
await app.register(registerObservabilityRoutes, {
  agentRuntime: agentRuntimeMode,
  configuration: factory,
  credentials,
  graph,
  mcp,
  store,
});
registerMutationLocks(app, store);
await app.register(registerProjectRoutes, { increments, mcp, store });
await app.register(registerCatalogRoutes, { agents, mcp, store });
await app.register(registerIncrementRoutes, {
  agents,
  requireDraftReview: factory.requireDraftReview ?? false,
  increments,
  registerRequirement(project, title, text, localId) {
    return registerRequirement(store, mcp, project, title, text, localId);
  },
  store,
});
await app.register(registerRequirementReviewRoutes, {
  agents,
  increments,
  simulation: mcp.mode === "test",
  store,
});
await app.register(registerRequirementRoutes, {
  checkClosure: (state) => checkClosure(state, mcp),
  prepareRepository: ignoreWorktreeDirectory,
  graph: workflowPort,
  mcp,
  refinementHostConfigured: Boolean(factory.runtime.executionDatabaseUrl),
  store,
});
await app.register(registerWorkflowEventRoutes, {
  graph: workflowPort,
  resumeEventToken,
  resumeLeases,
  store,
});
await app.register(registerRuntimeRoutes, { events, store });

await startServerLifecycle(app, {
  host: factory.host,
  port: factory.port,
  observation,
  outcomes,
  mcp,
  store,
});
