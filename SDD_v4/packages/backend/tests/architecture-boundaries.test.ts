import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { factoryConfiguration } from "../src/factory_software/configuration/index.js";
import { LocalMcpTraceability } from "../src/flow_sdd/adapters/in-memory-traceability.js";
import {
  createSkillRegistryFacade,
  type SkillResolution,
} from "../src/skill-registry/index.js";
import { AgentSessionRepository, AgentSqlitePersistence } from "../src/agents/index.js";
import { DEFAULT_AGENT_PROFILES } from "../src/agents/definitions/index.js";

test("factory configuration provides immutable domain-owned runtime paths", () => {
  const config = factoryConfiguration({
    SDD_PORT: "4123",
    SDD_UI_PORT: "5173",
    SDD_DATA_DIR: "/tmp/sdd-v4-config-test",
  });
  assert.equal(config.port, 4123);
  assert.match(config.runtime.refinementEntrypoint, /agents\/adapters\/refinement\/backend\.py$/);
  assert.doesNotMatch(config.runtime.refinementEntrypoint, /tests\/|\.data\//);
  assert.ok(Object.isFrozen(config));
  assert.ok(Object.isFrozen(config.runtime));
});

test("SPEC and task plan creation remain draft until explicit approvals", async () => {
  const mcp = new LocalMcpTraceability();
  const initial = await mcp.registerRequirement();
  const specification = await mcp.createSpecification(initial, "project", "# spec");
  assert.equal(specification.specificationStatus, "draft");
  const approvedSpec = await mcp.approveSpecification(specification, "project");
  assert.equal(approvedSpec.specificationStatus, "approved");
  const plan = await mcp.createTaskPlan(approvedSpec, "project", "1. Tarea [README.md]");
  assert.equal(plan.taskPlanStatus, "draft");
  const approvedPlan = await mcp.approveTaskPlan(plan, "project");
  assert.equal(approvedPlan.taskPlanStatus, "approved");
});

test("skill registry facade keeps consumers behind bounded resolver and document ports", async () => {
  const resolution: SkillResolution = {
    node: "parse_spec",
    policy: "observe-v1",
    delivery: "simulated",
    status: "selected",
    revision: 4,
    domains: ["backend"],
    needs: ["api.validate"],
    versions: [{ id: "version-1", digest: "a".repeat(64) }],
  };
  let closed = false;
  const facade = createSkillRegistryFacade({
    resolver: {
      async resolve(scope, operation) {
        assert.deepEqual(scope, { projectId: "project", phase: "requirements" });
        assert.equal(operation.node, "parse_spec");
        return resolution;
      },
    },
    delivery: {
      async read(decision, scope) {
        assert.equal(decision, resolution);
        assert.deepEqual(scope, { projectId: "project", phase: "requirements" });
        return [{ ...resolution.versions[0]!, body: "bounded skill document" }];
      },
    },
    close() {
      closed = true;
    },
  });

  const selected = await facade.resolve(
    { projectId: "project", phase: "requirements" },
    { node: "parse_spec", goal: "Validate API input" },
  );
  const documents = await facade.read(
    selected!,
    { projectId: "project", phase: "requirements" },
  );
  assert.equal(documents[0]?.body, "bounded skill document");
  await facade.close();
  assert.equal(closed, true);
});

test("skill registry catalog, documents and outcomes do not import SDD session state", async () => {
  const modules = [
    "../src/skill-registry/observer.ts",
    "../src/skill-registry/context-agent.ts",
    "../src/skill-registry/documents.ts",
    "../src/skill-registry/outcome-queue.ts",
    "../src/skill-registry/outcome-runtime.ts",
    "../src/skill-registry/outcome-sender.ts",
  ];
  for (const modulePath of modules) {
    const source = await readFile(new URL(modulePath, import.meta.url), "utf8");
    assert.doesNotMatch(source, /\b(?:AgentSession|SkillDecision|Checkpoint)\b/, modulePath);
    assert.doesNotMatch(source, /from\s+["']@sdd-v4\/domain["']/, modulePath);
  }
});

test("agents owns concrete profile, session and trace repositories through its public API", async () => {
  assert.equal(typeof AgentSessionRepository, "function");
  assert.equal(typeof AgentSqlitePersistence, "function");
  assert.equal(DEFAULT_AGENT_PROFILES.length, 5);

  const runtime = await readFile(
    new URL("../src/agents/runtimes/agent-runtime.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(runtime, /from\s+["']\.\.\/\.\.\/sqlite-store\.js["']/);
  assert.doesNotMatch(runtime, /\b(?:listAgentProfiles|saveAgentProfile|saveAgentSession)\b/);
  assert.match(runtime, /store\.agents\.profiles/);
  const lifecycle = await readFile(
    new URL("../src/agents/runtimes/session-lifecycle.ts", import.meta.url),
    "utf8",
  );
  assert.match(lifecycle, /store\.agents\.sessions/);

  assert.equal(
    await readFile(new URL("../src/agent-runtime.ts", import.meta.url), "utf8")
      .then(() => true)
      .catch((error: NodeJS.ErrnoException) => error.code === "ENOENT" ? false : Promise.reject(error)),
    false,
  );
});

test("application and runtime consumers delegate environment reads to factory configuration", async () => {
  const modules = [
    "../src/agents/runtimes/agent-runtime.ts",
    "../src/skill-registry/context-agent.ts",
    "../src/server.ts",
    "../src/validation-nodes.ts",
    "../src/studio-graph.ts",
  ];
  for (const modulePath of modules) {
    const source = await readFile(new URL(modulePath, import.meta.url), "utf8");
    assert.doesNotMatch(source, /\bprocess\.env\b/, modulePath);
    assert.match(source, /factory_software\/configuration/, modulePath);
  }
});

test("production sources have no test, example or generated-artifact path dependencies", async () => {
  const roots = [
    new URL("../src/", import.meta.url),
    new URL("../../frontend/src/", import.meta.url),
  ];
  for (const root of roots) {
    for (const file of await sourceFiles(new URL(root))) {
      const source = await readFile(file, "utf8");
      assert.doesNotMatch(
        source,
        /(?:["'`])(?:\.{0,2}\/)*(?:tests?|__tests__|fixtures?|examples)\/|\.data\/|\.playwright/i,
        file.pathname,
      );
    }
  }
});

test("domain and frontend obey their outer dependency boundaries", async () => {
  for (const file of await sourceFiles(new URL("../../domain/src/", import.meta.url))) {
    const source = await readFile(file, "utf8");
    assert.doesNotMatch(source, /from\s+["'](?:node:|fastify|pg|react|@sdd-v4\/backend)/, file.pathname);
  }
  for (const file of await sourceFiles(new URL("../../frontend/src/", import.meta.url))) {
    const source = await readFile(file, "utf8");
    assert.doesNotMatch(source, /packages\/backend|backend\/src/, file.pathname);
  }
});

test("Flow SDD depends on application ports instead of factory, stores, runtimes or skill internals", async () => {
  for (const file of await sourceFiles(new URL("../src/flow_sdd/", import.meta.url))) {
    const source = await readFile(file, "utf8");
    assert.doesNotMatch(
      source,
      /from\s+["'][^"']*(?:factory_software|sqlite-store|agents\/index|skill-registry|increment-store|git-adapter)[^"']*["']/,
      file.pathname,
    );
  }
});

test("MCP-SDD traceability code is owned by its domain and does not import Flow SDD internals", async () => {
  const root = new URL("../src/mcp_sdd/", import.meta.url);
  const files = await sourceFiles(root);
  assert.ok(files.some((file) => file.pathname.endsWith("/mcp_sdd/index.ts")));
  assert.ok(files.some((file) => file.pathname.endsWith("/mcp_sdd/ports/traceability.ts")));
  for (const file of files) {
    const source = await readFile(file, "utf8");
    assert.doesNotMatch(source, /from\s+["'][^"']*flow_sdd[^"']*["']/, file.pathname);
  }
  const composition = await readFile(new URL("../src/server.ts", import.meta.url), "utf8");
  assert.match(composition, /from\s+["']\.\/mcp_sdd\/index\.js["']/);
});

test("production TypeScript modules remain below the architectural size limit", async () => {
  for (const root of [
    new URL("../src/", import.meta.url),
    new URL("../../frontend/src/", import.meta.url),
  ]) {
    for (const file of await sourceFiles(root)) {
      if (!/\.[jt]sx?$/.test(file.pathname)) continue;
      const source = await readFile(file, "utf8");
      const lines = source.split(/\r?\n/).length;
      assert.ok(lines <= 500, `${file.pathname} tiene ${lines} líneas; límite 500`);
    }
  }
});

async function sourceFiles(root: URL): Promise<URL[]> {
  const files: URL[] = [];
  const rootPath = fileURLToPath(root);
  const entries = await readdir(rootPath, { withFileTypes: true });
  for (const entry of entries) {
    const child = join(rootPath, entry.name);
    if (entry.isDirectory()) {
      files.push(...await sourceFiles(pathToFileURL(child)));
    } else if (/\.[cm]?[jt]sx?$/.test(entry.name) && !entry.name.endsWith(".d.ts")) {
      files.push(pathToFileURL(child));
    }
  }
  return files;
}
