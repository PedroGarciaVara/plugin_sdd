import {guardCases} from "./guard-cases.mjs";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {resolve} from "node:path";
import {execFileSync} from "node:child_process";
const root=process.env.CLOSURE_ROOT;
async function post(path,body={},status=200) {
  const res=await fetch("http://127.0.0.1:"+process.env.SDD_PORT+"/api/"+path,
    {method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
  const data=await res.json();
  assert.equal(res.status,status,JSON.stringify([path,res.status,data.error,data.message,data.refinement]));
  return data;
}
async function run(name,decision){
  const {project}=await post("projects",{name,mode:"new",workspaceRoot:resolve(root,name)},201);
  const {requirement:r}=await post("requirements",{projectId:project.id,title:"REQ Formulario SQLite",
    text:"Crear un formulario web con nombre y email. Guardar y listar en SQLite mediante Python y HTML con JS. Rechazar vacíos."},201);
  const prefix="requirements/"+r.id+"/";
  const sessions=async()=> (await readFile(resolve(root,name+".sessions"),"utf8")).trim().split("\n");
  await post(prefix+"validate");
  const history=async()=>{
    const res=await fetch("http://127.0.0.1:"+process.env.SDD_PORT+"/api/requirements");
    assert.equal(res.status,200);
    return (await res.json()).requirements.find(item=>item.id===r.id).refinementHistory;
  };
  const specGate=await post(prefix+"start",{refinement:true});
  assert.equal(specGate.requirement.stage,"specification_approval");
  async function approveAndWait(predicate) {
    const accepted = await post(prefix+"approve", {}, 202);
    assert.equal(accepted.processing, true);
    for (let attempt=0; attempt<480; attempt++) {
      const response = await fetch("http://127.0.0.1:"+process.env.SDD_PORT+"/api/requirements/"+r.id);
      assert.equal(response.status, 200);
      const {requirement} = await response.json();
      if (predicate(requirement)) return requirement;
      assert.notEqual(requirement.status, "blocked", name+": "+requirement.summary);
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    throw new Error("Timeout waiting for approval: "+name);
  }
  const planGate=await approveAndWait(req => req.status==="awaiting_approval");
  assert.equal(planGate.stage,"task_plan_approval");
  if(decision==="escalate"){
    const failure=await approveAndWait(req => req.status==="blocked");
    assert.match(failure.summary,/gate_failed/);
    const [trace]=await history();
    assert.equal(trace.status,"blocked");
    assert.deepEqual(trace.steps.map(s=>[s.attempt,s.turns,s.gate]),[[1,2,false],[2,2,false]]);
    await post(prefix+"start",{},409);
    await post(prefix+"approve",{},409);
    const ids=await sessions();
    assert.equal(ids.length,2);
    assert.equal(new Set(ids).size,2);
    assert.deepEqual(trace.steps.map(s=>s.session),ids);
    const change=r.mcpTrace.changeId;
    assert.match(change,/^[0-9a-f-]{36}$/);
    const counts=JSON.parse(execFileSync("psql",["-X","-At","mcp_sdd","-c",`select json_build_array(
      (select count(*) from tasks.task where change_id='${change}' and status='done'),
      (select count(*) from verify.archive_record where change_id='${change}'))`],{encoding:"utf8"}));
    assert.deepEqual(counts,[0,0]);
    console.log(JSON.stringify({name,decision,counts,sessions:ids.length,reason:trace.reason}));
    return;
  }
  const retry = name.includes("retry");
  const paused = await approveAndWait(req => req.status==="running" &&
    req.refinementPause?.status === (retry ? "retry" : "waiting"));
  assert.equal(paused.stage, "implement");
  assert.equal((await sessions()).length,1);
  const first=await post(prefix+"start",{refinement:true},202);
  assert.equal(first.refinement.status,"waiting");
  const next=await post(prefix+"start",{},202);
  assert.equal(next.refinement.questionId,first.refinement.questionId);
  assert.equal((await sessions()).length,1);
  await post(prefix+"start",{refinement:false},409);
  await post(prefix+"approve",{},409);
  const pending=await history();
  assert.equal(pending.length,1);
  assert.equal(pending[0].steps.length,1);
  assert.equal(pending[0].steps[0].decision,"pending");
  assert.equal(pending[0].steps[0].question,first.refinement.questionId);
  const req=first.requirement;
  const args={decision,question_id:first.refinement.questionId,worktree:req.worktreePath,branch:req.branch,
    project_id:req.mcpTrace.projectId,change_id:req.mcpTrace.changeId,requirement_id:req.id};
  const python=process.env.SDD_HOST_PYTHON;
  const domain=process.env.SDD_PYTHON_DOMAIN_PATH;
  const hostAnswer=JSON.parse(execFileSync(python,["-B","../tests/copilot-turns/replay_backend.py"],{
    input:JSON.stringify(args),env:{...process.env,EMBEDDING_PROVIDER:"local",PYTHONPATH:domain+":"+root}}));
  if(decision==="reject"){
    const response=await post(prefix+"start",{},409);
    assert.equal(response.error,"REFINEMENT_BLOCKED");
    assert.equal((await sessions()).length,1);
  }else{
    const {requirement}=await post(prefix+"start");
    assert.equal(requirement.status,"awaiting_approval");
    assert.equal(new Set(await sessions()).size,3);
    assert.match(requirement.specMarkdown,/identificadores distintos/);
    assert.equal(await readFile(resolve(req.worktreePath,"spec.md"),"utf8"),requirement.specMarkdown);
  }
  const traces=await history();
  assert.equal(traces[0].steps[0].decision,decision);
  assert.ok(traces[0].steps[0].findings.some(f=>f.includes("duplicados")));
  if(decision==="approve"){
    assert.equal(traces.length,2);
    const [before,after]=traces[0].steps;
    assert.equal(before.version,pending[0].steps[0].version);
    assert.ok(after.version>before.version);
    assert.equal(after.version,hostAnswer.spec_version);
    assert.equal(after.revision,hostAnswer.task_revision);
    assert.equal(before.question,hostAnswer.question_id ?? first.refinement.questionId);
    console.log(JSON.stringify({versions:[before.version,after.version],revisions:[before.revision,after.revision]}));
    assert.ok(traces.flatMap(t=>t.steps).every(s=>s.turns===2 && s.parsed && s.gate));
  }
  const change=req.mcpTrace.changeId;
  assert.match(change,/^[0-9a-f-]{36}$/);
  const counts=JSON.parse(execFileSync("psql",["-X","-At","mcp_sdd","-c",`select json_build_array(
    (select count(*) from spec.open_question where change_id='${change}'),
    (select count(*) from tasks.task where change_id='${change}' and status='done'),
    (select count(*) from verify.archive_record where change_id='${change}'))`],{encoding:"utf8"}));
  assert.deepEqual(counts,[1,0,0]);
  console.log(JSON.stringify({name,decision,counts,sessions:(await sessions()).length}));
  if(decision==="approve") await guardCases({post,prefix,req,change,approveAndWait});
}
await Promise.all([run("RF16 retry","approve"),run("RF16 reject","reject"),run("RF19 escalate","escalate")]);
