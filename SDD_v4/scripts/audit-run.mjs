// Usage: node scripts/audit-run.mjs <requirement-id> [backend-port]
// Return only lifecycle metadata. Do not copy prompts, raw model output or user data.
import assert from "node:assert/strict";

const [, , requirementId, port = "4123"] = process.argv;
assert.ok(requirementId && /^\d+$/.test(port), "Indica el requisito y el puerto local");
async function get(path) {
  const response = await fetch(`http://127.0.0.1:${port}/api/${path}`);
  assert.ok(response.ok, `HTTP ${response.status} al consultar ${path}`);
  return response.json();
}
const { graph } = await get("langgraph/topology");
const { run } = await get("langgraph/runs/" + encodeURIComponent(requirementId));
const { requirement, checkpoint, checkpointStats, sessions, events, pendingNodes } = run;
assert.equal(requirement.id, requirementId);
assert.equal(requirement.status, "completed");
assert.equal(checkpoint.requirementId, requirementId);
assert.equal(checkpoint.terminalStatus, "completed");
assert.equal(checkpoint.stage, requirement.stage);
assert.deepEqual(pendingNodes, []);
assert.ok(checkpointStats.checkpoints > 0 && checkpointStats.writes > 0);
const route = ["__start__", ...checkpoint.events.map(e => e.stage), "__end__"];
const edges = new Set(graph.edges.map(e => e.source + " → " + e.target));
const traversed = new Set();
for (let i = 1; i < route.length; ++i) {
  const edge = route[i - 1] + " → " + route[i];
  assert.ok(edges.has(edge), `Transición no declarada: ${edge}`);
  traversed.add(edge);
}
const nodes = new Set(route);
for (const node of graph.nodes) assert.ok(nodes.has(node.id), "Falta el nodo " + node.id);
const timeline = events.filter(e => e.kind !== "check");
let timelineCursor = 0;
for (const expected of checkpoint.events) {
  while (timelineCursor < timeline.length && timeline[timelineCursor].stage !== expected.stage) timelineCursor++;
  assert.ok(timelineCursor < timeline.length, "Falta o está desordenado el nodo " + expected.stage);
  timelineCursor++;
}
assert.ok(checkpoint.executionTasks.length > 0);
const successful = sessions.filter(s => s.status === "completed" && s.workingDirectory === checkpoint.worktreePath);
for (const s of sessions) {
  assert.equal(s.projectId, requirement.projectId);
  assert.equal(s.requirementId, requirement.id);
  assert.ok(s.finishedAt && Date.parse(s.finishedAt) >= Date.parse(s.startedAt));
  assert.ok(["completed","blocked","error"].includes(s.status));
}
assert.equal(new Set(sessions.map(s => s.id)).size, sessions.length);
for (const [phase, stage] of [["requirements","parse_spec"],["planning","create_task_plan"],
  ["execution","implement"],["testing","testing"]]) {
  const count = route.filter(n => n === stage).length;
  const phaseSessions = successful.filter(s => s.phase === phase);
  if (phase === "execution" || phase === "testing") {
    for (const task of checkpoint.executionTasks) {
      assert.equal(phaseSessions.filter(s => s.taskId === task.id && s.taskKey === task.key).length, 1, phase + " " + task.key);
    }
    assert.equal(phaseSessions.length, checkpoint.executionTasks.length);
  } else assert.equal(phaseSessions.length, count, phase);
}
for (const node of ["verify_deterministic", "validate_release_integrity", "commit_and_finish"]) {
  assert.equal(checkpoint.checks.filter(c => c.node === node).at(-1)?.conclusion, "pass", node);
}
const { canonical } = await get("requirements/" + encodeURIComponent(requirementId));
const { items } = await get("canvas?projectId=" + encodeURIComponent(requirement.projectId));
assert.equal(canonical.change.change_id, requirement.mcpTrace.changeId);
const phases = canonical.phases.map(({phase,status}) => ({phase,status}));
const tasks = checkpoint.executionTasks.map(({id,key}) => ({
  id, key, status: items.find(item => item.type === "task" && item.id === id)?.status ?? "missing"
}));
const issues = [];
for (const name of ["init","explore","propose","spec","design","tasks","apply","verify","archive"]) {
  if (!phases.some(p => p.phase === name && p.status === "completed")) issues.push("Fase pendiente " + name);
}
if (canonical.change.status !== "archived") issues.push("Cambio sin archivar");
for (const task of tasks) {
  if (task.status !== "done") issues.push("Tarea " + task.key + " en estado " + task.status);
}
if (issues.length) process.exitCode = 2;
const result = {
  langGraph: "pass", mcp: {status:canonical.change.status, phases, tasks, issues},
  requirementId, projectId: requirement.projectId, status: requirement.status, mcpTrace: requirement.mcpTrace,
  nodes: nodes.size, declaredEdges: graph.edges.length, traversedEdges: traversed.size,
  otherEdges: [...edges].filter(e => !traversed.has(e)), checkpointStats, pendingNodes,
  events: events.map(({id, stage, at, kind}) => ({id,stage,at,kind})),
  sessions: sessions.map(({id,agentName,runtime,phase,status,taskKey,startedAt,finishedAt}) =>
    ({id,agentName,runtime,phase,status,taskKey,startedAt,finishedAt})),
  checks: checkpoint.checks.map(({node,code,conclusion,at}) => ({node,code,conclusion,at})),
  verification: checkpoint.verificationOutput.split("\n").filter(line => /^(Node|Python) tests: ran=/.test(line)),
};
console.log(JSON.stringify(result, null, 2));
