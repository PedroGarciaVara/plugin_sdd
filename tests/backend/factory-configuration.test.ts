import assert from "node:assert/strict";
import test from "node:test";
import {
  agentChildProcessEnvironment,
  agentModelRoutingConfiguration,
  clearResumeEventToken,
  factoryConfiguration,
  pythonDomainChildProcessEnvironment,
} from "../../SDD_v4/project_configuration/runtime/index.js";
import { routeAgentModel } from "../../SDD_v4/SDK_copilot/model-routing.js";

test("factory configuration validates ports, flags, credentials and legacy runtime timeout aliases", () => {
  const configuration = factoryConfiguration({
    SDD_PORT: "4200",
    SDD_UI_PORT: "5200",
    SDD_CREDENTIAL_DIR: "/configured/credentials",
    SDD_DATA_DIR: "configured-data",
    SDD_MCP_TEST_MODE: "1",
    SDD_REQUIRE_DRAFT_REVIEW: "1",
    SDD_RESUME_EVENT_TOKEN: "resume-secret",
    COPILOT_SESSION_TIMEOUT_MS: "45000",
  });

  assert.equal(configuration.port, 4200);
  assert.equal(configuration.uiPort, 5200);
  assert.equal(configuration.credentialDirectory, "/configured/credentials");
  assert.match(configuration.dataRoot, /configured-data$/);
  assert.equal(configuration.testMode, true);
  assert.equal(configuration.agentRuntime, "copilot");
  assert.equal(configuration.requireDraftReview, true);
  assert.equal(configuration.resumeEventToken, "resume-secret");
  assert.equal(configuration.runtime.timeoutMs, 45000);
  assert.equal(configuration.runtime.sandboxEnabled, true);
  assert.equal(configuration.runtime.sandboxMaxOutputBytes, 120_000);
  assert.match(configuration.runtime.sandboxRoot, /configured-data[\\/]agent-sandbox$/);
  assert.ok(Object.isFrozen(configuration));
  assert.ok(Object.isFrozen(configuration.runtime));
  assert.ok(Object.isFrozen(configuration.runtime.processEnvironment));
  assert.throws(() => factoryConfiguration({ SDD_PORT: "0" }), /Puerto inválido/);
  assert.throws(
    () => factoryConfiguration({ SDD_AGENT_TIMEOUT_MS: "1.5" }),
    /timeout/,
  );
});

test("agent runtime can be explicitly real while MCP stays in test mode", () => {
  const configuration=factoryConfiguration({SDD_MCP_TEST_MODE:"1",SDD_AGENT_RUNTIME:"copilot"});
  assert.equal(configuration.testMode,true);
  assert.equal(configuration.agentRuntime,"copilot");
});

test("resume token consumption stays owned by configuration", () => {
  const environment: NodeJS.ProcessEnv = {
    SDD_RESUME_EVENT_TOKEN: "one-time-token",
  };
  assert.equal(factoryConfiguration(environment).resumeEventToken, "one-time-token");
  clearResumeEventToken(environment);
  assert.equal(environment.SDD_RESUME_EVENT_TOKEN, undefined);
});

test("factory configuration owns validated model routing and preserves profile fallback", () => {
  const configuration = agentModelRoutingConfiguration({
    SDD_MODEL_COMPLEX: "complex-model",
    SDD_MODEL_BOUNDED: "bounded:model",
    SDD_MODEL_EXECUTION: "execution-model",
    SDD_MODEL_TESTING: "invalid model",
  });
  const profile = {
    id: "execution",
    name: "Execution",
    phase: "execution",
    description: "Executes",
    model: "auto",
    instructions: "Execute",
    enabled: true,
  } as const;
  const task = {
    id: "task",
    key: "task",
    title: "Task",
    objective: "Small",
    acceptanceChecks: ["passes"],
    status: "ready",
  } as const;

  assert.ok(Object.isFrozen(configuration));
  assert.ok(Object.isFrozen(configuration.phaseModels));
  assert.equal(configuration.phaseModels.testing, undefined);
  assert.deepEqual(routeAgentModel(profile, task, configuration), {
    model: "execution-model",
    alternative: "auto",
    reason: "phase",
  });
  assert.equal(
    routeAgentModel(profile, task, agentModelRoutingConfiguration({
      SDD_MODEL_BOUNDED: "bounded:model",
    })).model,
    "bounded:model",
  );
});

test("factory configuration freezes the child-process environment contract", () => {
  const configuration = factoryConfiguration({
    HOME: "/configured/home",
    LANG: "es_ES.UTF-8",
    PATH: "/configured/bin",
    DATABASE_URL: "postgres://runtime",
    EMBEDDING_PROVIDER: "openai",
  });

  assert.deepEqual(configuration.runtime.processEnvironment, {
    home: "/configured/home",
    language: "es_ES.UTF-8",
    path: "/configured/bin",
  });
  assert.equal(configuration.runtime.executionDatabaseUrl, "postgres://runtime");
  assert.equal(configuration.runtime.embeddingProvider, "openai");
});

test("factory configuration limits database credentials to their authorized child", () => {
  const configuration = factoryConfiguration({
    HOME: "/configured/home",
    PATH: "/configured/bin",
    PYTHONPATH: "/configured/python",
    DATABASE_URL: "postgres://execution-secret",
    MCP_SDD_HOST_DATABASE_URL: "postgresql+psycopg://host-secret",
    SDD_SKILL_DATABASE_URL: "postgres://registry-secret",
  });
  const agentEnvironment = agentChildProcessEnvironment(configuration.runtime);
  assert.equal(agentEnvironment.DATABASE_URL, undefined);
  assert.equal(agentEnvironment.MCP_SDD_HOST_DATABASE_URL, undefined);
  assert.equal(agentEnvironment.SDD_SKILL_DATABASE_URL, undefined);
  assert.equal(agentEnvironment.CI, "1");

  const mcpEnvironment = pythonDomainChildProcessEnvironment(configuration.mcpSdd);
  assert.equal(mcpEnvironment.DATABASE_URL, "postgres://execution-secret");
  assert.equal(mcpEnvironment.MCP_SDD_HOST_DATABASE_URL, undefined);
  assert.match(mcpEnvironment.PYTHONPATH ?? "", /\/SDD_v4\/mcp_sdd\/python/);

  const authorized = pythonDomainChildProcessEnvironment(
    configuration.mcpSdd,
    { hostDatabaseUrl: configuration.mcpSdd.hostDatabaseUrl! },
  );
  assert.equal(
    authorized.MCP_SDD_HOST_DATABASE_URL,
    "postgresql+psycopg://host-secret",
  );
  assert.equal(authorized.DATABASE_URL, "postgres://execution-secret");
});
