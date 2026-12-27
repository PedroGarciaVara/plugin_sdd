import assert from "node:assert/strict";
import {appendFile,readFile,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {execFileSync} from "node:child_process";

const root = resolve(process.env.CLOSURE_ROOT);
const port = process.env.SDD_PORT;
const request = async (path, body, expected=200) => {
  const res = await fetch("http://127.0.0.1:"+port+"/api/"+path,
    body ? {method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify(body)} : {});
  const data = await res.json();
  assert.equal(res.status,expected,data.message ?? data.error);
  return data;
};
const sql = query => JSON.parse(execFileSync("psql",["-X","-At","mcp_sdd","-c",query],{encoding:"utf8"}));
async function exercise(name, fail) {
  const path = resolve(root,name);
  const {project} = await request("projects",{name,workspaceRoot:path,mode:"new"},201);
  const {requirement:r} = await request("requirements",{projectId:project.id,title:"REQ Formulario SQLite",
    text:"Crear un formulario web con nombre y email. Guardar y listar en SQLite mediante Python y HTML con JS. Rechazar vacíos."},201);
  const action=(a,status=200)=>request("requirements/"+r.id+"/"+a,{},status);
const waitForRequirement=async predicate=>{
  for(let attempt=0;attempt<480;attempt++){
    const current=(await request("requirements/"+r.id)).requirement;
    if(predicate(current)) return current;
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  throw new Error("El workflow no alcanzó el estado esperado: "+JSON.stringify((await request("requirements/"+r.id)).requirement));
};
  await action("validate");
  const specGate=(await action("start")).requirement;
  assert.equal(specGate.stage,"specification_approval");
  assert.equal(specGate.status,"awaiting_approval");
  await action("approve",202);
  const planGate=await waitForRequirement(requirement=>requirement.stage==="task_plan_approval"||requirement.status==="blocked");
  assert.equal(planGate.stage,"task_plan_approval");
  assert.equal(planGate.status,"awaiting_approval");
  await action("approve",202);
  const finalGate=await waitForRequirement(requirement=>requirement.stage==="human_approval"||requirement.status==="blocked");
  if(fail) {
    assert.equal(finalGate.stage,"terminal");
    assert.equal(finalGate.status,"blocked");
  } else {
    assert.equal(finalGate.stage,"human_approval",JSON.stringify(finalGate));
    assert.equal(finalGate.status,"awaiting_approval");
  }
  await action("accept-final",409);
  const change=r.mcpTrace.changeId;
  assert.match(change,/^[0-9a-f-]{36}$/);
  if(fail) {
    await action("accept-final",409);
    assert.deepEqual(sql(`select json_build_array(
      coalesce((select bool_and(status <> 'done') from tasks.task where change_id='${change}'), true),
      (select count(*) from tasks.execution_run where change_id='${change}'),
      (select count(*) from verify.archive_record where change_id='${change}'),
      (select count(*) from verify.execution_receipt where change_id='${change}'))`),
      [true,0,0,0]);
    console.log(JSON.stringify({name,change,task:"test_failed",run:"blocked",archives:0}));
    return;
  }
  await action("approve",202);
  const done=await waitForRequirement(requirement=>requirement.status==="completed"||requirement.status==="blocked");
  assert.equal(done.status,"completed");
  assert.ok(done.mcpTrace.executionRunId,JSON.stringify({stage:done.stage,status:done.status,summary:done.summary,mcpTrace:done.mcpTrace}));
  const html=resolve(path,"index.html"), original=await readFile(html);
  try {
    await appendFile(html,"<!-- mutation -->");
    assert.equal((await action("accept-final",409)).error,"CLOSURE_NOT_VERIFIED");
  } finally { await writeFile(html,original); }
  const accepted=(await action("accept-final")).requirement;
  assert.ok(accepted.mcpTrace.archiveId);
  assert.equal((await action("accept-final")).requirement.mcpTrace.archiveId,accepted.mcpTrace.archiveId);
  const counts=sql(`select json_build_array(
    (select count(*) from tasks.task where change_id='${change}' and status='done'),
    (select count(*) from verify.execution_receipt where change_id='${change}' and content->>'outcome'='passed'),
    (select count(*) from verify.archive_record where change_id='${change}'),
    (select count(*) from core.change_phase where change_id='${change}' and status='completed'))`);
  const taskCount=sql(`select count(*) from tasks.task where change_id='${change}'`);
  assert.deepEqual(counts,[taskCount,taskCount*2,1,9]);
  const receipts=sql(`select json_agg(json_build_object('task',t.task_key,'status',t.status,
    'phase',coalesce(r.content->>'phase','task'),'check',r.content->>'checkId',
    'outcome',r.content->>'outcome','commit',r.content->>'gitCommit','fence',r.fence)
    order by r.fence,t.task_key) from tasks.task t join verify.execution_receipt r using(task_id)
    where t.change_id='${change}'`);
  assert.equal(new Set(receipts.map(r=>r.task)).size,taskCount);
  for (const task of new Set(receipts.map(r=>r.task))) {
    const pair = receipts.filter(r=>r.task===task);
    assert.deepEqual(pair.map(r=>r.phase),["task","final"]);
    assert.equal(pair[0].check,pair[1].check);
    assert.ok(pair.every(r=>r.outcome==="passed" && r.commit===done.mcpTrace.gitCommit && r.status==="done"));
  }
  const audit=JSON.parse(execFileSync(process.execPath,["scripts/audit-run.mjs",r.id,port]));
  assert.equal(audit.mcp.issues.length,0);
  console.log(JSON.stringify({name,change,counts,receipts,duplicateAcceptance:"idempotent",modifiedHtml:409,audit}));
}
await Promise.all([exercise("Formulario API",false),exercise("Formulario fallo",true)]);
