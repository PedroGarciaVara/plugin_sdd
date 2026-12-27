import assert from "node:assert/strict";
import { test } from "node:test";
import { WORKFLOW_GRAPH_NODES } from "../../SDD_v4/flujo_SDD/grafo/workflow-topology.js";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { factoryConfiguration } from "../../SDD_v4/project_configuration/runtime/index.js";
import { LocalMcpTraceability } from "../../SDD_v4/flujo_SDD/adapters/in-memory-traceability.js";
import {
  createSkillRegistryFacade,
  type SkillResolution,
} from "../../SDD_v4/skill_registry/index.js";
import { AgentSessionRepository, AgentSqlitePersistence } from "../../SDD_v4/agent_session/index.js";
import { DEFAULT_AGENT_PROFILES } from "../../SDD_v4/agent_session/definitions/index.js";

const backendRoots = [
  "packages/backend/src", "flujo_SDD", "agent_session", "SDK_copilot",
  "skill_registry", "skill_optimization", "credentials", "project_configuration", "mcp_sdd",
].map((path) => new URL(`../../SDD_v4/${path}/`, import.meta.url));

test("every workflow node has its own stage directory and entry point", async () => {
  const root = new URL("../../SDD_v4/flujo_SDD/etapas/", import.meta.url);
  const stages = WORKFLOW_GRAPH_NODES
    .filter(node => node.kind !== "entry" && node.kind !== "exit")
    .map(node => node.id);
  const directories = (await readdir(root, { withFileTypes: true }))
    .filter(entry => entry.isDirectory()).map(entry => entry.name);
  assert.deepEqual(directories.sort(), stages.sort());
  for (const stage of stages) {
    assert.ok((await readdir(new URL(stage + "/", root))).includes("index.ts"), stage);
  }
});

test("only SDK_copilot imports the Copilot SDK", async () => {
  for (const root of backendRoots) {
    if (root.pathname.endsWith("/SDK_copilot/")) continue;
    for (const file of await sourceFiles(root)) {
      assert.doesNotMatch(await readFile(file, "utf8"), /@microsoft\/copilot-sdk/, file.pathname);
    }
  }
});

test("factory configuration provides immutable domain-owned runtime paths", () => {
  const config = factoryConfiguration({
    SDD_PORT: "4123",
    SDD_UI_PORT: "5173",
    SDD_DATA_DIR: "/tmp/sdd-v4-config-test",
  });
  assert.equal(config.port, 4123);
  assert.match(config.runtime.refinementEntrypoint, /agent_session\/adapters\/refinement\/backend\.py$/);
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
    "../../SDD_v4/skill_registry/observer.ts",
    "../../SDD_v4/skill_registry/selection/context-agent.ts",
    "../../SDD_v4/skill_registry/catalog/documents.ts",
    "../../SDD_v4/skill_registry/outcomes/outcome-queue.ts",
    "../../SDD_v4/skill_registry/outcomes/outcome-runtime.ts",
    "../../SDD_v4/skill_registry/outcomes/outcome-sender.ts",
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
    new URL("../../SDD_v4/agent_session/runtimes/agent-runtime.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(runtime, /from\s+["'][^"']*sqlite-store\.js["']/);
  assert.doesNotMatch(runtime, /\b(?:listAgentProfiles|saveAgentProfile|saveAgentSession)\b/);
  assert.match(runtime, /store\.agents\.profiles/);
  const lifecycle = await readFile(
    new URL("../../SDD_v4/agent_session/runtimes/session-lifecycle.ts", import.meta.url),
    "utf8",
  );
  assert.match(lifecycle, /store\.agents\.sessions/);

  assert.equal(
    await readFile(new URL("../../SDD_v4/packages/backend/src/agent-runtime.ts", import.meta.url), "utf8")
      .then(() => true)
      .catch((error: NodeJS.ErrnoException) => error.code === "ENOENT" ? false : Promise.reject(error)),
    false,
  );
});

test("application and runtime consumers delegate environment reads to factory configuration", async () => {
  const modules = [
    "../../SDD_v4/agent_session/runtimes/agent-runtime.ts",
    "../../SDD_v4/skill_registry/selection/context-agent.ts",
    "../../SDD_v4/packages/backend/src/server.ts",
    "../../SDD_v4/flujo_SDD/validation/validation-nodes.ts",
    "../../SDD_v4/flujo_SDD/grafo/studio-graph.ts",
  ];
  for (const modulePath of modules) {
    const source = await readFile(new URL(modulePath, import.meta.url), "utf8");
    assert.doesNotMatch(source, /\bprocess\.env\b/, modulePath);
    assert.match(source, /project_configuration\/runtime/, modulePath);
  }
});

test("production sources have no test, example or generated-artifact path dependencies", async () => {
  const roots = [
    ...backendRoots,
    new URL("../../SDD_v4/packages/frontend/src/", import.meta.url),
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
  for (const file of await sourceFiles(new URL("../../SDD_v4/packages/domain/src/", import.meta.url))) {
    const source = await readFile(file, "utf8");
    assert.doesNotMatch(source, /from\s+["'](?:node:|fastify|pg|react|@sdd-v4\/backend)/, file.pathname);
  }
  for (const file of await sourceFiles(new URL("../../SDD_v4/packages/frontend/src/", import.meta.url))) {
    const source = await readFile(file, "utf8");
    assert.doesNotMatch(source, /packages\/backend|backend\/src/, file.pathname);
  }
});

test("Flow SDD application and HTTP handlers depend on ports instead of concrete stores or runtimes", async () => {
  for (const file of await sourceFiles(new URL("../../SDD_v4/flujo_SDD/", import.meta.url))) {
    if (/\/flujo_SDD\/(grafo|etapas|validation|adapters\/discoveries\.ts)/.test(file.pathname)) continue;
    const source = await readFile(file, "utf8");
    assert.doesNotMatch(
      source,
      /from\s+["'][^"']*(?:project_configuration|sqlite-store|agent_session\/index|skill_registry|increment-store|git-adapter)[^"']*["']/,
      file.pathname,
    );
  }
});

test("MCP-SDD traceability code is owned by its domain and does not import Flow SDD internals", async () => {
  const root = new URL("../../SDD_v4/mcp_sdd/", import.meta.url);
  const files = await sourceFiles(root);
  assert.ok(files.some((file) => file.pathname.endsWith("/mcp_sdd/index.ts")));
  assert.ok(files.some((file) => file.pathname.endsWith("/mcp_sdd/ports/traceability.ts")));
  for (const file of files) {
    const source = await readFile(file, "utf8");
    assert.doesNotMatch(source, /from\s+["'][^"']*flujo_SDD[^"']*["']/, file.pathname);
  }
  const composition = await readFile(new URL("../../SDD_v4/packages/backend/src/server.ts", import.meta.url), "utf8");
  assert.match(composition, /from\s+["']\.\.\/\.\.\/\.\.\/mcp_sdd\/index\.js["']/);
});

test("production TypeScript modules remain below the architectural size limit", async () => {
  for (const root of [
    ...backendRoots,
    new URL("../../SDD_v4/packages/frontend/src/", import.meta.url),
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
    if (["third_party", "python", "__pycache__"].includes(entry.name)) continue;
    if (entry.isDirectory()) {
      files.push(...await sourceFiles(pathToFileURL(child)));
    } else if (/\.[cm]?[jt]sx?$/.test(entry.name) && !entry.name.endsWith(".d.ts")) {
      files.push(pathToFileURL(child));
    }
  }
  return files;
}
