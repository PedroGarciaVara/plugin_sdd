const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, rm, readFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { randomUUID } = require('node:crypto');
const { testAuthorSession, TEST_AUTHOR_TOOL } = require('../dist/runtime/testAuthorSession');
const { toolsForSddRole, REQUIRED_AGENTS } = require('../dist/runtime/sddSessionConfig');
const { TestArtifactAuthor } = require('../dist/runtime/testArtifactAuthor');
const { prepareTaskTests } = require('../dist/runtime/testPreparationScheduler');
const taskId=randomUUID(), revision=randomUUID();
const task={task_id:taskId,task_key:'hello',status:'ready',expected_outputs:[{path:'product/hello.py'}]};
const catalog={tasks:[{task_id:taskId,tests:[{test_id:randomUUID(),test_revision_id:revision,digest:'a'.repeat(64),definition:{mode:'script',execution_stage:'task',procedure:['assert behavior']}}]}]};
test('author session has content capability and no terminal, edit, catalog write or delegation',async()=>{
 let current=0; const base={customAgents:REQUIRED_AGENTS.map(name=>({name,prompt:'role',tools:toolsForSddRole(name)})),mcpServers:{'mcp-sdd':{type:'local',command:'python',args:[]}}};
 const config=testAuthorSession(base,{project_name:'p',change_id:randomUUID()},'/tmp',{},()=>current++);
 assert.equal(config.agent,'agent-test'); assert.ok(config.availableTools.includes(TEST_AUTHOR_TOOL));
 for(const tool of ['bash','shell','edit','create','apply_patch','task','mcp-sdd-propose_task_test','sdd_run_approved_tasks']){
  assert.ok(!config.availableTools.includes(tool));
  assert.equal((await config.hooks.onPreToolUse({toolName:tool},{sessionId:'s'})).permissionDecision,'deny');
 }
 assert.ok(!config.mcpServers['mcp-sdd'].tools.includes('propose_task_test'));
 assert.equal((await config.onPermissionRequest({kind:'write',fileName:'/tmp/product.py'},{})).kind,'reject');
 assert.ok(current>0);
});
test('real isolated initial red test is sealed before any implementation callback',async t=>{
 const workspace=await mkdtemp(join(tmpdir(),'sdd-prep-work-'));
 const receipts=await mkdtemp(join(tmpdir(),'sdd-prep-receipts-'));
 t.after(()=>Promise.all([rm(workspace,{recursive:true,force:true}),rm(receipts,{recursive:true,force:true})]));
 const actions=[]; let sealed;
 const bridge=async(action,data)=>{
  actions.push(action);
  if(action==='test_preparation_acquire') return {preparation_id:randomUUID(),task_id:taskId,generation:1,status:'generating',owner:data.owner,revisions:[{test_revision_id:revision}],artifact_directory:`tests/sdd/${taskId}/1`};
  if(action==='test_preparation_seal'){sealed=data;return {status:'prepared'};}
  if(action==='test_preparation_block') return {status:'blocked'};
  throw new Error(action);
 };
 const result=await prepareTaskTests({bridge,workspace,configurationDigest:'a'.repeat(64),receiptDirectory:receipts,tasks:[task],catalog,
  author:async(task,tests,writer)=>{await writer.write(revision,`import pathlib,unittest\nclass Hello(unittest.TestCase):\n def test_cli(self):\n  self.assertTrue(pathlib.Path('product/hello.py').is_file(), 'implementation missing')\n`);return randomUUID();}});
 assert.equal(sealed.initial_results[0].outcome,'failed'); assert.equal(sealed.initial_results[0].classification,'functional');
 assert.equal(result.checks.length,1); assert.ok(result.snapshotPaths.includes('product/hello.py'));
 assert.deepEqual(actions,['test_preparation_acquire','test_preparation_seal']);
 const file=JSON.parse(await readFile(join(receipts,sealed.initial_results[0].receipt_id+'.json'),'utf8'));
 assert.equal(file.outcome,'failed'); assert.match(file.stderr,/implementation missing/);
});
test('zero discovered tests blocks preparation instead of sealing or launching implementation',async t=>{
 const workspace=await mkdtemp(join(tmpdir(),'sdd-prep-zero-'));
 const receipts=await mkdtemp(join(tmpdir(),'sdd-prep-zero-receipts-'));
 t.after(()=>Promise.all([rm(workspace,{recursive:true,force:true}),rm(receipts,{recursive:true,force:true})]));
 const actions=[];
 await assert.rejects(prepareTaskTests({workspace,receiptDirectory:receipts,configurationDigest:'a'.repeat(64),tasks:[task],catalog,
  bridge:async(action,data)=>{actions.push(action);return {generation:1,status:'generating',owner:data.owner,artifact_directory:`tests/sdd/${taskId}/1`};},
  author:async(task,tests,writer)=>{await writer.write(revision,'# no test\n');return randomUUID();}}));
 assert.deepEqual(actions,['test_preparation_acquire','test_preparation_block']);
});

test('manual relaunch reconciles an expired preparation before requesting a new generation',async()=>{
 const actions=[];
 const bridge=async(action,data)=>{actions.push(action);
  if(action==='test_preparation_status') return {status:'generating',generation:4};
  if(action==='test_preparation_reconcile') {assert.equal(data.generation,4);return {status:'blocked'};}
  if(action==='test_preparation_acquire') throw new Error('stop after acquire');
 };
 await assert.rejects(prepareTaskTests({bridge,workspace:'/tmp',receiptDirectory:'/tmp/outside',configurationDigest:'a'.repeat(64),tasks:[task],catalog,
  reconcileExpired:true,author:async()=>assert.fail('author not yet allowed')}),/stop after acquire/);
 assert.deepEqual(actions,['test_preparation_status','test_preparation_reconcile','test_preparation_acquire']);
});
test('manual relaunch cannot adopt another live preparation',async()=>{
 const actions=[];
 await assert.rejects(prepareTaskTests({workspace:'/tmp',receiptDirectory:'/tmp/outside',configurationDigest:'a'.repeat(64),tasks:[task],catalog,
  reconcileExpired:true,author:async()=>assert.fail('must not author'),bridge:async(action)=>{actions.push(action);
   if(action==='test_preparation_status') return {status:'generating',generation:4};
   throw new Error('Cannot reconcile a live test preparation');
  }}),/live/);
 assert.deepEqual(actions,['test_preparation_status','test_preparation_reconcile']);
});


test('manual relaunch can reconcile an expired preparation reported obsolete', async()=>{
 const actions=[];
 await assert.rejects(prepareTaskTests({workspace:'/tmp',receiptDirectory:'/tmp/outside',configurationDigest:'a'.repeat(64),tasks:[task],catalog,
  reconcileExpired:true,author:async()=>assert.fail('not yet authoring'),bridge:async(action,data)=>{actions.push(action);
   if(action==='test_preparation_status') return {status:'obsolete',generation:4};
   if(action==='test_preparation_reconcile') {assert.equal(data.generation,4);return {status:'blocked'};}
   throw new Error('stop after acquire');
  }}),/stop after acquire/);
 assert.deepEqual(actions,['test_preparation_status','test_preparation_reconcile','test_preparation_acquire']);
});

test('integration tests are authored and baseline checked with related outputs, but tagged final',async t=>{
 const workspace=await mkdtemp(join(tmpdir(),'sdd-prep-final-'));
 const receipts=await mkdtemp(join(tmpdir(),'sdd-prep-final-receipts-'));
 t.after(()=>Promise.all([rm(workspace,{recursive:true,force:true}),rm(receipts,{recursive:true,force:true})]));
 const related=randomUUID(), final=randomUUID();
 const cases=structuredClone(catalog);
 cases.tasks[0].tests.push({test_id:randomUUID(),test_revision_id:final,digest:'b'.repeat(64),
  definition:{mode:'script',execution_stage:'final',additional_task_ids:[related],procedure:['combine both outputs']}});
 cases.tasks.push({task_id:related,tests:structuredClone(catalog.tasks[0].tests)});
 let seals=0;
 const result=await prepareTaskTests({workspace,receiptDirectory:receipts,configurationDigest:'a'.repeat(64),
  tasks:[task,{...task,task_id:related,task_key:'sum',expected_outputs:[{path:'sum.py'}]}],catalog:cases,
  bridge:async(action,data)=>{
   if(action==='test_preparation_acquire')return {generation:1,status:'generating',artifact_directory:`tests/sdd/${data.task_id}/1`};
   if(action==='test_preparation_seal'){seals++;assert.equal(data.initial_results.length,seals===1?2:1);return {};}
   throw new Error(action);
  },author:async(current,tests,writer)=>{
   if(current.task_id===taskId)assert.equal(current.related_outputs[0].expected_outputs[0].path,'sum.py');
   for(const test of tests)await writer.write(test.test_revision_id,`import pathlib,unittest\nclass Behavior(unittest.TestCase):\n def test_cli(self):\n  self.assertTrue(pathlib.Path('product/hello.py').is_file())\n`);
   return randomUUID();
  }});
 assert.equal(seals,2);
 const check=result.checks.find(row=>row.executionStage==='final');
 assert.ok(check); assert.deepEqual(check.taskKeys,['hello']);
 const {checksForTask}=require('../dist/runtime/executionConfiguration');
 assert.equal(checksForTask(result.checks,task).length,1);
 assert.equal(checksForTask(result.checks,task,'final').length,2);
 assert.ok(result.snapshotPaths.includes('sum.py'));
});

test('integration referencing an absent or rejected task never acquires an author lease',async()=>{
 for(const related of [undefined,{...task,task_id:randomUUID(),status:'rejected'}]){
  const cases=structuredClone(catalog);
  cases.tasks[0].tests.push({test_id:randomUUID(),test_revision_id:randomUUID(),definition:{mode:'script',execution_stage:'final',
   additional_task_ids:[related?.task_id??randomUUID()],procedure:['joint check']}});
  await assert.rejects(prepareTaskTests({workspace:'/tmp',receiptDirectory:'/tmp/outside',configurationDigest:'a'.repeat(64),
   tasks:[task,...(related?[related]:[])],catalog:cases,
   bridge:async()=>assert.fail('must fail before acquiring'),author:async()=>assert.fail('must not author')}),/FINAL_TEST_TASK_SCOPE_UNAVAILABLE/);
 }
});
