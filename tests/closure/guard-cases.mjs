import assert from "node:assert/strict";
import {readFile, writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {execFileSync} from "node:child_process";
import {randomUUID} from "node:crypto";

const sql = query => execFileSync("psql",["-X","-qAt","-v","ON_ERROR_STOP=1","mcp_sdd","-c",query],{encoding:"utf8"}).trim();

export async function guardCases({post,prefix,req,change,approveAndWait}) {
  assert.ok(process.env.PGHOST?.startsWith("/tmp/sdd-closure."),"Disposable DB required");
  const projectId=req.mcpTrace.projectId;
  for (const id of [projectId,change]) assert.match(id,/^[0-9a-f-]{36}$/i);
  const id=randomUUID();
  const head=()=>execFileSync("git",["-C",req.worktreePath,"rev-parse","HEAD"],{encoding:"utf8"}).trim();
  const initial=head();
  const pending=async(expected)=>{
    const data=await post(prefix+"approve",{},409);
    assert.equal(data.error,"CLOSURE_NOT_VERIFIED");
    assert.match(data.message,expected);
    assert.equal(sql(`select count(*) from tasks.task where change_id='${change}' and status='done'`),"0");
    assert.equal(head(),initial);
  };
  sql(`insert into spec.open_question(open_question_id,project_id,change_id,status,question)
       values ('${id}','${projectId}','${change}','open','guard case')`);
  await pending(/ampliaciones/);
  sql(`update spec.open_question set status='answered',answer='dismissed' where open_question_id='${id}'`);
  const app=resolve(req.worktreePath,"app.py"), original=await readFile(app);
  try {
    await writeFile(app,Buffer.concat([original,Buffer.from("\n# guard mutation\n")]));
    await pending(/contenido/);
  } finally { await writeFile(app,original); }

  const done=await approveAndWait(req => req.status==="completed");
  assert.equal(done.status,"completed");
  const run=done.mcpTrace.executionRunId;
  assert.match(run,/^[0-9a-f-]{36}$/);
  const counts=JSON.parse(sql(`select json_build_array(count(*),count(distinct content->>'checkId'),
    count(*) filter(where content->>'phase'='final')) from verify.execution_receipt where run_id='${run}'`));
  assert.deepEqual(counts,[6,3,3]);
  const finding=randomUUID();
  sql(`insert into verify.finding(finding_id,project_id,change_id,verification_report_id,finding_key,
         finding_type,title,description,severity,status)
       select '${finding}',project_id,change_id,verification_report_id,'guard','non_conformity',
           'guard','guard','high','open' from verify.verification_report
       where change_id='${change}' limit 1`);
  const blocked=async()=>{
    assert.equal((await post(prefix+"accept-final",{},409)).error,"CLOSURE_NOT_VERIFIED");
    assert.equal(sql(`select count(*) from verify.archive_record where change_id='${change}'`),"0");
  };
  await blocked();
  sql(`update verify.finding set status='resolved' where finding_id='${finding}'`);
  const artifact=sql(`select content->'artifacts'->0->>'path' from verify.test_preparation_evidence join verify.test_preparation using(preparation_id)
    where task_id in (select task_id from tasks.task where change_id='${change}') limit 1`);
  assert.match(artifact,/^tests\/sdd\/[\w/-]+\.py$/);
  const file=resolve(req.worktreePath,"../..",artifact);
  const prior=await readFile(file);
  try {
    await writeFile(file,"# obsolete");
    await blocked();
  } finally { await writeFile(file,prior); }
  const archived=(await post(prefix+"accept-final")).requirement.mcpTrace.archiveId;
  assert.ok(archived);
  assert.equal((await post(prefix+"accept-final")).requirement.mcpTrace.archiveId,archived);
  console.log(JSON.stringify({guards:["pending","tree","finding","staleTest"],receipts:counts,archived:true}));
}
