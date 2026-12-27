import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AgentRuntime } from "../../SDD_v4/agent_session/index.js";
import { SqliteStore } from "../../SDD_v4/packages/backend/src/infrastructure/sqlite-store.js";
import { configureObservation, SkillResolver, type Catalog } from "../../SDD_v4/skill_registry/observer.js";
import { validateContextSelection } from "../../SDD_v4/skill_registry/observer.js";
import { parseSkillSelection } from "../../SDD_v4/skill_registry/selection/skill-agent.js";
import { buildSpecialistGraph, inspectSpecialistGraph, runSpecialistGraph } from "../../SDD_v4/skill_registry/selection/specialist-graph.js";
import { CODEBASE_MEMORY_READ_TOOLS } from "../../SDD_v4/SDK_copilot/specialist-sdk.js";

test("observación y modo desactivado mantienen el prompt y aíslan proyecto, sesión y errores", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "sdd-observe-"));
  const file = join(root, "state.sqlite");
  const store = new SqliteStore(file);
  t.after(async () => {
    store.database.close();
    await rm(root, { recursive: true, force: true });
  });
  const calls: unknown[] = [];
  const catalog: Catalog = {
    async candidates(...args) {
      calls.push(args);
      if (calls.length > 1) throw new Error("secret-catalog-connection");
      return {
        revision: 42,
        items: [{ id: "v1", digest: "a".repeat(64), covers: ["dialog.criteria"], tokens: 100 }],
      };
    },
  };
  const resolver = new SkillResolver(
    catalog,
    (s) => s.projectId === "p1" && s.phase === "requirements",
    "fixture-v1",
  );
  const runtime = new AgentRuntime(store, true, undefined, resolver);
  const input = {
    projectId: "p1",
    requirementId: "r1",
    phase: "requirements" as const,
    operation: {
      node: "enrichDraft" as const,
      goal: "Especificar navegación por teclado de un diálogo privado",
    },
    prompt: "Mismo mensaje",
    workingDirectory: join(root, ".sdd-worktrees", "project"),
  };
  const off = await new AgentRuntime(store, true).launch(input);
  const other = await runtime.launch({ ...input, projectId: "p2" });
  assert.equal(off.skillDecision, undefined);
  assert.equal(other.skillDecision, undefined);
  assert.equal(calls.length, 0);
  const session = await runtime.launch(input);
  const saved = store.getAgentSession(session.id)!;
  assert.equal(saved.prompt, off.prompt);
  assert.equal(saved.skillDecision?.delivery, "simulated");
  assert.equal(saved.skillDecision?.versions[0]?.id, "v1");
  assert.equal(saved.skillDecision?.preparationGraph?.parentSessionId, saved.id);
  assert.deepEqual(saved.skillDecision?.preparationGraph?.nodes.map(node => node.id), [
    "context_agent", "discover_skill_candidates", "skill_agent",
  ]);
  assert.equal(JSON.stringify(saved).includes("privado"), false);
  assert.equal(calls.length,1);
  const [scope,node,needs,tokenizer]=(calls[0] as unknown[]) as [unknown,string,Array<{domain:string;capability:string;terms?:string[]}>,string];
  assert.deepEqual(scope,{projectId:"p1",phase:"requirements"});
  assert.equal(node,"enrichDraft");
  assert.equal(tokenizer,"fixture-v1");
  assert.ok(needs.some(need=>need.capability==="dialog.criteria"));
  assert.deepEqual(new Set(needs.filter(need=>need.capability==="__context_search__").map(need=>need.domain)),
    new Set(["frontend","backend","databricks","powerbi","transversal"]));
  const empty = await runtime.launch({
    ...input,
    operation: { node: "parse_spec", goal: "Corregir título" },
  });
  assert.equal(empty.skillDecision?.status, "none");
  assert.equal(calls.length, 1);
  await assert.rejects(runtime.launch(input),/fase queda bloqueada/);
  const failure=store.listAgentSessions("r1").at(-1)!;
  assert.equal(failure.skillDecision?.status, "unavailable");
  assert.equal(failure.prompt, off.prompt);
  assert.equal(failure.status, "error");
  assert.equal(JSON.stringify(failure).includes("secret-catalog"), false);
  assert.equal(failure.skillDecision?.preparationFailureNode, "discover_skill_candidates");
  assert.deepEqual(failure.skillDecision?.preparationGraph?.nodes.map(node => [node.id, node.status]), [
    ["context_agent", "completed"],
    ["discover_skill_candidates", "failed"],
  ]);
});

test("sin configuración o con destino externo la observación queda apagada", () => {
  assert.equal(configureObservation({}), undefined);
  const env = {
    SDD_SKILL_DATABASE_URL: "postgresql://test:test@example.org/registry",
    SDD_SKILL_TOKENIZER: "fixture-v1",
    SDD_SKILL_PROJECT: "p1",
    SDD_SKILL_PHASES: "execution",
  };
  assert.equal(configureObservation(env), undefined);
  assert.equal(env.SDD_SKILL_DATABASE_URL, undefined);
});

test("modo activo sin una URL local válida no abre conexiones", () => {
  const env = {SDD_SKILL_MODE:"active",SDD_SKILL_DATABASE_URL:"postgresql://test:test@127.0.0.1/db"};
  assert.equal(configureObservation(env),undefined);
  assert.equal(env.SDD_SKILL_DATABASE_URL,undefined);
});

test("las skills seleccionadas no se reportan entregadas por el runtime fixture", async t => {
  const root = await mkdtemp(join(tmpdir(), "sdd-delivery-"));
  const store = new SqliteStore(join(root, "state.sqlite"));
  t.after(async () => { store.database.close(); await rm(root,{recursive:true,force:true}); });
  const resolver = new SkillResolver({
    async candidates() {
      return {revision:7,items:[{id:"skill-v1",digest:"a".repeat(64),covers:["web.calculator.requirement"],tokens:80}]};
    },
  }, () => true, "fixture-v1");
  const runtime = new AgentRuntime(store,true,undefined,resolver,undefined,{
    async read(decision,scope) {
      assert.equal(decision.revision,7);
      assert.deepEqual(scope,{projectId:"project",phase:"requirements"});
      return [{id:"skill-v1",digest:"a".repeat(64),body:"REGLA CALCULADORA: incluir operaciones científicas y teclado accesible."}];
    },
  });
  const session=await runtime.launch({projectId:"project",requirementId:"requirement",phase:"requirements",
    workingDirectory:join(root,".sdd-worktrees","project"),
    operation:{node:"parse_spec",goal:"Especificar calculadora científica web"},prompt:"Redacta spec.md"});
  assert.equal(session.skillDecision?.delivery,"simulated");
  assert.doesNotMatch(session.prompt,/REGLA CALCULADORA/);
  assert.equal(session.prompt.includes("<system>"),false);
});

test("skill agent selecciona índices exactos y backend valida grupo, presupuesto y relaciones", () => {
  const candidates=[
    {id:"a",digest:"a".repeat(64),title:"A",description:"A",whenToUse:"always",whenToAvoid:"never",domains:["frontend"],covers:["ui"],tokens:60},
    {id:"b",digest:"b".repeat(64),title:"B",description:"B",whenToUse:"always",whenToAvoid:"never",domains:["frontend"],covers:[],tokens:20,match:"dependency" as const},
  ];
  const output=JSON.stringify({selectedIndices:[0,1]});
  assert.deepEqual(parseSkillSelection(output,candidates),["a","b"]);
  assert.deepEqual(validateContextSelection(["a","b"],candidates,100).map(item=>item.id),["a","b"]);
  assert.throws(()=>validateContextSelection(["a","b"],candidates,70),/presupuesto/);
  assert.throws(()=>parseSkillSelection(JSON.stringify({selectedIndices:[2]}),candidates),/índices ajenos/);
  assert.throws(()=>parseSkillSelection(JSON.stringify({selectedIndices:[0,0]}),candidates),/índices ajenos/);
});

test("context agent y skill agent son roles separados y consultan candidatos aunque la inferencia no detecte capacidad", async () => {
  let observed:unknown;
  const resolver=new SkillResolver({async candidates(_scope,_node,needs){
    observed=needs;
    return {revision:9,items:[{id:"summary-candidate",digest:"a".repeat(64),covers:[],tokens:20,title:"Guía de teclado",description:"Accesibilidad web",whenToUse:"cuando hay navegación",whenToAvoid:"backend",domains:["frontend"],match:"text"}]};
  }},()=>true,"fixture-v1",{async prepare(input){
    assert.equal(input.projectContext,"Mapa del worktree");
    return {contextSummary:"Etapa de revisión de navegación por teclado.",sessionId:"ctx-9",toolsUsed:["search_graph"]};
  }},{async select(input){
    assert.equal(input.projectContext,"Mapa del worktree");
    assert.equal(input.contextSummary,"Etapa de revisión de navegación por teclado.");
    assert.equal(input.candidates[0]?.id,"summary-candidate");
    return {selectedIds:[],sessionId:"skill-9"};
  }});
  const decision=await resolver.resolve({projectId:"p1",phase:"requirements",parentSessionId:"parent-session"},{node:"parse_spec",goal:"Revisar el nombre de la calculadora",projectContext:"Mapa del worktree"});
  assert.ok((observed as Array<{capability:string}>).some(need=>need.capability==="__context_search__"));
  assert.equal(decision?.selector,"skill-registry-agent");
  assert.equal(decision?.contextAgentSessionId,"ctx-9");
  assert.deepEqual(decision?.contextToolsUsed,["search_graph"]);
  assert.equal(decision?.skillAgentSessionId,"skill-9");
  assert.equal(decision?.contextSummary,"Etapa de revisión de navegación por teclado.");
  assert.equal(decision?.status,"none");
  assert.equal(decision?.preparationGraph?.parentSessionId,"parent-session");
  assert.deepEqual(decision?.preparationGraph?.nodes.map(node=>node.id),["context_agent","discover_skill_candidates","skill_agent"]);
});

test("LangGraph ejecuta los nodos context_agent y skill_agent en orden antes de resolver", async () => {
  const calls:string[]=[];
  const candidate={id:"playwright-v1",digest:"a".repeat(64),covers:["browser.e2e"],tokens:20,domains:["frontend"]};
  const graph=buildSpecialistGraph({async candidates(){
    calls.push("catalog");
    return {revision:12,items:[candidate]};
  }},{async prepare(input){
    calls.push("context_agent");
    assert.equal(input.projectContext,"Mapa del repositorio");
    return {contextSummary:"Contexto resumido.",sessionId:"ctx-graph"};
  }},{async select(input){
    calls.push("skill_agent");
    assert.equal(input.contextSummary,"Contexto resumido.");
    assert.deepEqual(input.candidates.map(item=>item.id),[candidate.id]);
    return {selectedIds:[candidate.id],sessionId:"skill-graph"};
  }});
  const topology=await inspectSpecialistGraph(graph);
  assert.ok(topology.nodes.includes("context_agent"));
  assert.ok(topology.nodes.includes("skill_agent"));
  assert.match(topology.mermaid,/context_agent.*discover_skill_candidates/s);
  const result=await runSpecialistGraph(graph,{
    scope:{projectId:"project",phase:"testing",parentSessionId:"agent-42"},
    operation:{node:"testing",goal:"Validar navegación de navegador",projectContext:"Mapa del repositorio"},
    needs:[{domain:"frontend",capability:"browser.e2e"}],skillNeeds:["browser.e2e"],tokenizer:"fixture-v1",
  });
  assert.deepEqual(calls,["context_agent","catalog","skill_agent"]);
  assert.deepEqual(result.selectedIds,[candidate.id]);
  assert.equal(result.contextSessionId,"ctx-graph");
  assert.equal(result.skillSessionId,"skill-graph");
  assert.equal(result.parentSessionId,"agent-42");
  assert.equal(result.graphRunId,"skill-preparation:agent-42");
  assert.deepEqual(result.nodeTrace.map(node=>node.id),["context_agent","discover_skill_candidates","skill_agent"]);
});

test("codebase-memory MCP solo expone herramientas de consulta al agente de contexto", () => {
  assert.ok(CODEBASE_MEMORY_READ_TOOLS.includes("search_graph"));
  assert.ok(CODEBASE_MEMORY_READ_TOOLS.includes("get_architecture"));
  assert.ok(CODEBASE_MEMORY_READ_TOOLS.includes("get_code_snippet"));
  assert.ok(!CODEBASE_MEMORY_READ_TOOLS.includes("index_repository" as never));
  assert.ok(!CODEBASE_MEMORY_READ_TOOLS.includes("delete_project" as never));
  assert.ok(!CODEBASE_MEMORY_READ_TOOLS.includes("manage_adr" as never));
});
