const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { runExecutionScheduler } = require('../dist/runtime/executionScheduler');
const { workspaceManifest, freezeWorkspace } = require('../dist/runtime/workspaceSnapshot');

test('snapshot freezes bytes and rejects symlink escapes', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sdd-snapshot-'));
  const storage = await fs.mkdtemp(path.join(os.tmpdir(), 'sdd-snapshots-'));
  try {
    await fs.writeFile(path.join(root, 'input'), 'before');
    const snapshot = await freezeWorkspace(root, storage);
    try {
      await fs.writeFile(path.join(root, 'input'), 'after');
      assert.equal(await fs.readFile(path.join(snapshot.path, 'input'), 'utf8'), 'before');
      assert.notEqual((await workspaceManifest(root)).digest, snapshot.digest);
    } finally { await snapshot.dispose(); }
    await fs.symlink('/etc/passwd', path.join(root, 'escape'));
    await assert.rejects(workspaceManifest(root), /simbólicos/);
  } finally { await fs.rm(root, { recursive: true, force: true }); await fs.rm(storage, { recursive: true, force: true }); }
});

test('host reserves and checks two tasks in sequence; model cannot choose the cursor', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sdd-scheduler-'));
  const storage = await fs.mkdtemp(path.join(os.tmpdir(), 'sdd-receipts-'));
  const order = []; let next = 0;
  try {
    await fs.writeFile(path.join(root, 'code'), 'first');
    const state = await runExecutionScheduler({
      workspace: root, configurationDigest: 'a'.repeat(64), receiptDirectory: storage,
      checks: [{ id: 'probe', argv: ['/usr/bin/python3', '-c', 'assert open("code").read() == "implemented"'], timeoutMs: 5000 }],
      bridge: async (action, data) => {
        order.push(action);
        if (action === 'execution_start') return { run_id: 'test', status: 'running', fence: 0 };
        if (action === 'execution_acquire') return ++next > 2
          ? { run_id: 'test', status: 'completed', fence: next }
          : { run_id: 'test', status: 'running', fence: next, task: { task_id: `task-${next}`, current_version: 2 } };
        if (action === 'execution_submitted') return { run_id: 'test', status: 'running', fence: next, task: { task_id: `task-${next}`, current_version: 3 } };
        assert.equal(action, 'execution_finish');
        assert.equal(data.task_version, 3);
        assert.equal(data.receipts.length, 1);
        assert.equal(data.receipts[0].outcome, 'passed');
        assert.equal(data.receipts[0].configurationDigest, 'a'.repeat(64));
        assert.equal(data.receipts[0].taskId, `task-${next}`);
        return { run_id: 'test', status: 'running', fence: next };
      },
      execute: async task => { order.push(task.task_id); await fs.writeFile(path.join(root, 'code'), 'implemented'); },
    });
    assert.equal(state.status, 'completed');
    assert.deepEqual(order, ['execution_start', 'execution_acquire', 'task-1', 'execution_submitted', 'execution_finish', 'execution_acquire', 'task-2', 'execution_submitted', 'execution_finish', 'execution_acquire']);
  } finally { await fs.rm(root, { recursive: true, force: true }); await fs.rm(storage, { recursive: true, force: true }); }
});

test('failed check blocks task and prevents assignment of the next task', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sdd-scheduler-failure-'));
  const storage = await fs.mkdtemp(path.join(os.tmpdir(), 'sdd-receipts-'));
  const actions = [];
  try {
    await assert.rejects(runExecutionScheduler({
      workspace: root, configurationDigest: 'a'.repeat(64), receiptDirectory: storage,
      checks: [{ id: 'fail', argv: ['/usr/bin/false'], timeoutMs: 5000 }], execute: async () => {},
      bridge: async action => {
        actions.push(action);
        return { run_id: 'test', status: 'running', fence: 1, task: { task_id: 'task-1', current_version: 2 } };
      },
    }), /Check fail: failed/);
    assert.deepEqual(actions, ['execution_start', 'execution_acquire', 'execution_submitted', 'execution_stop']);
  } finally { await fs.rm(root, { recursive: true, force: true }); await fs.rm(storage, { recursive: true, force: true }); }
});

test('scheduler and file mutations stay in their intended roles', () => {
  const { toolsForSddRole, validateAllowedExternalTools } = require('../dist/runtime/sddSessionConfig');
  const { scheduledTaskAgents } = require('../dist/runtime/scheduledTaskAgent');
  const coordinator = toolsForSddRole('agent_plugin_sdd', [], true, true);
  const executor = toolsForSddRole('execute-agent', [], true, true);
  assert.ok(coordinator.includes('sdd_run_approved_tasks'));
  assert.ok(!coordinator.includes('apply_patch'));
  assert.ok(executor.includes('create'));
  assert.ok(executor.includes('apply_patch'));
  assert.ok(!executor.includes('sdd_run_approved_tasks'));
  assert.throws(() => validateAllowedExternalTools(['apply_patch']));
  const worker = scheduledTaskAgents([{ name: 'execute-agent', prompt: 'worker', tools: executor }])[0];
  assert.ok(worker.tools.includes('apply_patch'));
  assert.ok(!worker.tools.includes('sdd_execute_check'));
  assert.ok(!worker.tools.includes('mcp-sdd-update_task_status'));
  assert.ok(!worker.tools.includes('mcp-sdd-create_archive_record'));
});

test('SDK child excludes editor bootstrap variables and host credentials', () => {
  const { environmentForAgentRuntime } = require('../dist/runtime/sddSessionConfig');
  assert.deepEqual(environmentForAgentRuntime({ PATH: '/usr/bin', NODE_OPTIONS: '--require editor.js', VSCODE_ESM_ENTRYPOINT: 'editor', MCP_SDD_HOST_DATABASE_URL: 'private', MCP_SDD_HOST_USER_ID: 'human' }), { PATH: '/usr/bin' });
});

test('Linux runtime selection uses the OS libc even if Electron report omits it', { skip: process.platform !== 'linux' || process.arch !== 'x64' }, () => {
  const { detectLinuxLibc, bundledRuntimePath } = require('../dist/runtime/bundledCopilotRuntime');
  assert.equal(detectLinuxLibc(), 'glibc');
  assert.match(bundledRuntimePath(path.resolve(__dirname, '..'), 'x64', 'glibc'), /copilot-sdk-linux-x64/);
  assert.match(bundledRuntimePath(path.resolve(__dirname, '..'), 'x64', 'musl'), /copilot-sdk-linuxmusl-x64/);
  assert.throws(() => bundledRuntimePath('/missing', 'x64', 'glibc'), /Falta el runtime/);
});
test('manual relaunch of a completed run reports completion without acquiring or executing again',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'sdd-completed-'));
 const storage=await fs.mkdtemp(path.join(os.tmpdir(),'sdd-receipts-'));
 const actions=[],states=[];let executions=0;
 try {
  const state=await runExecutionScheduler({workspace:root,configurationDigest:'a'.repeat(64),receiptDirectory:storage,
   checks:[{id:'check',argv:['/usr/bin/true'],timeoutMs:1000}],retryPending:true,
   bridge:async action=>{actions.push(action);return {run_id:'done',status:'completed',fence:2};},
   execute:async()=>{executions++;},onState:state=>states.push(state.status)});
  assert.equal(state.status,'completed');assert.equal(executions,0);
  assert.deepEqual(actions,['execution_retry_pending','execution_start']);assert.deepEqual(states,['completed']);
 }finally{await fs.rm(root,{recursive:true,force:true});await fs.rm(storage,{recursive:true,force:true});}
});

test('completed implementation reruns every task test on the final workspace before final receipts',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'sdd-final-tests-'));
 const storage=await fs.mkdtemp(path.join(os.tmpdir(),'sdd-final-receipts-'));
 const actions=[];
 try {
  const state=await runExecutionScheduler({workspace:root,configurationDigest:'a'.repeat(64),receiptDirectory:storage,
   checks:[{id:'check',argv:['/usr/bin/true'],timeoutMs:1000}],
   finalTasks:[{task_id:'first',task_key:'a',status:'done'},{task_id:'second',task_key:'b',status:'done'}],
   bridge:async(action,data)=>{actions.push(action);if(action==='execution_final_checks'){
    assert.deepEqual(data.receipts.map(row=>row.taskId),['first','second']);
    assert.ok(data.receipts.every(row=>row.outcome==='passed'));
   }return {run_id:'done',status:'completed',fence:2};},execute:async()=>assert.fail('Must not reimplement')});
  assert.equal(state.status,'completed');
  assert.deepEqual(actions,['execution_start','execution_begin_final_checks','execution_final_checks']);
 }finally{await fs.rm(root,{recursive:true,force:true});await fs.rm(storage,{recursive:true,force:true});}
});

test('final integration waits for both tasks; failure blocks final validation and relaunch retries it',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'sdd-integration-'));
 const storage=await fs.mkdtemp(path.join(os.tmpdir(),'sdd-final-receipts-'));
 t.after(()=>Promise.all([fs.rm(root,{recursive:true,force:true}),fs.rm(storage,{recursive:true,force:true})]));
 const tasks=[{task_id:'first',task_key:'first',current_version:1},{task_id:'second',task_key:'second',current_version:1}];
 let cursor=0, completed=false, allowFinal=false, executed=0; const phases=[];
 const options={workspace:root,receiptDirectory:storage,configurationDigest:'a'.repeat(64),finalTasks:tasks,
  checks:[{id:'unit',argv:['/usr/bin/true'],timeoutMs:1000},
   {id:'integration',taskKeys:['first'],executionStage:'final',timeoutMs:1000,
    argv:['/usr/bin/python3','-c',"assert open('first').read()+open('second').read() == '12'"]}],
  execute:async task=>{executed++;await fs.writeFile(path.join(root,task.task_id),task.task_id==='first'?'1':allowFinal?'2':'bad');},
  bridge:async(action,data)=>{
   phases.push(action);
   const state={run_id:'r',status:completed?'completed':'running',fence:cursor};
   if(action==='execution_acquire'){
    if(cursor===tasks.length){completed=true;return {...state,status:'completed'};}
    return {...state,task:tasks[cursor++]};
   }
   if(action==='execution_submitted')return {...state,task:tasks[cursor-1]};
   if(action==='execution_finish')assert.deepEqual(data.receipts.map(row=>row.checkId),['unit']);
   if(action==='execution_final_checks'){
    assert.equal(executed,2);assert.equal(data.receipts.filter(row=>row.checkId==='integration').length,1);
   }
   return state;
  }};
 await assert.rejects(runExecutionScheduler(options),/Final check integration: failed/);
 assert.equal(phases.at(-1),'execution_fail_final_checks');
 assert.equal(executed,2);
 await fs.writeFile(path.join(root,'second'),'2');
 phases.length=0;
 assert.equal((await runExecutionScheduler({...options,retryPending:true})).status,'completed');
 assert.equal(executed,2); assert.ok(!phases.includes('execution_acquire'));
 assert.equal(phases.at(-1),'execution_final_checks');
});
