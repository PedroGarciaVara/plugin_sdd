import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import cors from "@fastify/cors";
import Fastify from "fastify";
import { AgentRuntime } from "../../../agent_session/index.js";
import { PythonRefinementRuntime } from "../../../agent_session/adapters/refinement/runtime.js";
import { credentialRoutes } from "../../../credentials/credential-routes.js";
import { CredentialStore } from "../../../credentials/credential-store.js";
import { EventBus } from "./infrastructure/event-bus.js";
import { McpSddTraceability } from "../../../mcp_sdd/index.js";
import { LocalMcpTraceability } from "../../../flujo_SDD/adapters/in-memory-traceability.js";
import { registerIncrementRoutes } from "../../../flujo_SDD/http/increment-routes.js";
import {
  registerRequirementRoutes,
} from "../../../flujo_SDD/http/requirement-routes.js";
import { registerRequirementReviewRoutes } from "../../../flujo_SDD/http/requirement-review-routes.js";
import { registerWorkflowEventRoutes } from "../../../flujo_SDD/http/workflow-event-routes.js";
import { registerCatalogRoutes } from "./http/catalog-routes.js";
import { registerMutationLocks } from "./http/mutation-locks.js";
import { registerObservabilityRoutes } from "./http/observability-routes.js";
import { registerProjectRoutes } from "../../../project_configuration/http/project-routes.js";
import { registerRuntimeRoutes } from "./http/runtime-routes.js";
import { startServerLifecycle } from "./http/server-lifecycle.js";
import {
  clearResumeEventToken,
  factoryConfiguration,
  resolveRuntimeDatabase,
} from "../../../project_configuration/runtime/index.js";
import { buildWorkflowGraph } from "../../../flujo_SDD/grafo/workflow-graph.js";
import { RequirementWorkflowService } from "../../../flujo_SDD/application/requirement-workflow-service.js";
import { checkClosure } from "../../../flujo_SDD/etapas/verify/release-closure.js";
import { Command } from "@langchain/langgraph";
import type { GraphState } from "@sdd-v4/domain";
import type { SddWorkflowGraphPort } from "../../../flujo_SDD/ports/workflow-graph.js";
import { IncrementStore } from "../../../flujo_SDD/adapters/increment-store.js";
import { SqliteStore } from "./infrastructure/sqlite-store.js";
import { ignoreWorktreeDirectory } from "../../../flujo_SDD/adapters/git-adapter.js";
import {
  configureObservation,
  configureOutcomes,
} from "../../../skill_registry/index.js";
import {
  registerRequirement,
} from "../../../flujo_SDD/application/requirement-registration.js";
import { SqliteResumeLease } from "../../../flujo_SDD/adapters/sqlite-resume-lease.js";

const base = factoryConfiguration();
const credentials = new CredentialStore(base.credentialDirectory);
const factory = await resolveRuntimeDatabase(base, credentials);
const observation = configureObservation({ ...factory.environment });
const outcomes = configureOutcomes({ ...factory.environment }, factory.dataRoot);
const store = new SqliteStore(resolve(factory.dataRoot, "sdd-v4.sqlite"));
const increments = new IncrementStore(store.database);
const resumeLeases = new SqliteResumeLease(store.database, 2 * 60 * 60 * 1000);
const events = new EventBus();
store.onEvent = (event) => events.publish(event);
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
    ? new PythonRefinementRuntime(() => mcp.refinementHostDatabaseUrl, factory)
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
const requirementWorkflow = new RequirementWorkflowService(
  workflowPort,
  mcp,
  store,
  Boolean(factory.runtime.executionDatabaseUrl),
  (state) => checkClosure(state, mcp),
  ignoreWorktreeDirectory,
);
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
  workflow: requirementWorkflow,
});
await app.register(registerRequirementReviewRoutes, {
  agents,
  increments,
  simulation: mcp.mode === "test",
  store,
});
await app.register(registerRequirementRoutes, {
  workflow: requirementWorkflow,
  graph: workflowPort,
  mcp,
  store,
  checkClosure: (state) => checkClosure(state, mcp),
  refinementHostConfigured: Boolean(factory.runtime.executionDatabaseUrl),
  prepareRepository: ignoreWorktreeDirectory,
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
