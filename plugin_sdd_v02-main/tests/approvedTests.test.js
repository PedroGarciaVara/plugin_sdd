const test = require('node:test');
const assert = require('node:assert/strict');
const { generateApprovedTests } = require('../dist/runtime/approvedTests');
const { AgentActivityStore } = require('../dist/runtime/agentActivity');
const { toolsForSddRole } = require('../dist/runtime/sddSessionConfig');

test('agent-test has catalog writing authority and no product editing or shell', () => {
  const tools = toolsForSddRole('agent-test');
  assert.ok(tools.includes('mcp-sdd-propose_task_test'));
  assert.ok(tools.includes('mcp-sdd-list_task_tests'));
  for (const denied of ['edit','create','apply_patch','bash','task','mcp-sdd-update_task_status']) assert.ok(!tools.includes(denied));
  assert.ok(!toolsForSddRole('execute-agent').includes('mcp-sdd-propose_task_test'));
});
test('catalog completion requires agent delegation and persisted host coverage', async () => {
  for (const mode of ['ok','no-delegate','missing','stale']) {
    const activity = new AgentActivityStore(); let key;
    const runtime = { activity, enable: async()=>{}, send: async(prompt, value)=>{
      key=value; assert.match(prompt,/propose_task_test/);
      if(mode!=='no-delegate') for(const type of ['subagent.started','subagent.completed']) activity.sdkEvent(key,{type,data:{agentName:'agent-test',toolCallId:'test'}});
    }};
    const run = () => generateApprovedTests(runtime,{project_name:'p',change_id:'c'},'s',async()=>{
      if(mode==='stale') throw new Error('obsolete');
      return {catalog_status:'verified',test_count:mode==='missing'?0:2,tasks:[{task_id:'t',tests:[{}]}]};
    });
    if(mode==='ok') {await run();assert.equal(activity.get(key).status,'completed');}
    else {await assert.rejects(run());assert.equal(activity.get(key).status,'blocked');}
  }
});

test('unfinished tasks cannot start using catalog coverage as executable test readiness', async () => {
  const { requirePreparedTaskTests } = require('../dist/runtime/executionTestGate');
  let calls = 0;
  const verify = async () => { calls++; return {catalog_status:'verified',execution_readiness:'not_prepared'}; };
  await requirePreparedTaskTests([{status:'done'},{status:'rejected'}],verify);
  assert.equal(calls,0);
  await assert.rejects(requirePreparedTaskTests([{status:'ready'}],verify),/TEST_ARTIFACTS_NOT_PREPARED/);
  await assert.rejects(requirePreparedTaskTests([{status:'test_failed'}],verify),/TEST_ARTIFACTS_NOT_PREPARED/);
  await assert.rejects(requirePreparedTaskTests([{status:'ready'}],async()=>{throw new Error('TEST_CATALOG_MISSING');}),/TEST_CATALOG_MISSING/);
});

test('host passes effective canonical policy; missing policy permits explicit integration',async()=>{
 for(const value of [undefined,false,true]){
  const activity=new AgentActivityStore();let observed;
  const runtime={activity,enable:async()=>{},send:async(prompt,key)=>{
   observed=JSON.parse(prompt.slice(prompt.lastIndexOf('\n')+1));
   for(const type of ['subagent.started','subagent.completed'])activity.sdkEvent(key,{type,data:{agentName:'agent-test',toolCallId:'policy'}});
  }};
  await generateApprovedTests(runtime,{project_name:'p',change_id:'c'},'s',async()=>({catalog_status:'verified',test_count:1,tasks:[{tests:[{}]}]}),
   value===undefined?{}:{execution_contract:{task_tests_only:value}});
  assert.equal(observed.canonical_test_policy.task_tests_only,value===true);
 }
});

test('test prompt adds >64-bit boundary cases only when the requirement requests them', async () => {
  const activity = new AgentActivityStore();
  let prompt;
  const runtime = {
    activity,
    enable: async () => {},
    send: async (value, key) => {
      prompt = value;
      for (const type of ['subagent.started', 'subagent.completed']) {
        activity.sdkEvent(key, { type, data: { agentName: 'agent-test', toolCallId: 'boundary' } });
      }
    },
  };
  await generateApprovedTests(runtime, { project_name: 'p', change_id: 'c' }, 's',
    async () => ({ catalog_status: 'verified', test_count: 1, tasks: [{ task_id: 't', tests: [{}] }] }));
  assert.match(prompt, /18446744073709551616/);
  assert.match(prompt, /-18446744073709551616/);
  assert.match(prompt, /exige explícitamente magnitudes mayores de 64 bits/);
  assert.match(prompt, /No añadas esa obligación/);
  assert.match(prompt, /no pide magnitudes/);
  assert.match(prompt, /conserva las categorías y/);
  assert.match(prompt, /casos originales/);
});

test('disable during test-catalog verification prevents late callback completion', async () => {
  const deferredVerify = (() => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; })();
  const activity = new AgentActivityStore();
  let cycle = 1;
  const runtime = {
    activity,
    enable: async () => {},
    captureHostLifecycleCycle: () => cycle,
    isHostLifecycleCycleCurrent: value => value === cycle,
    send: async (prompt, key) => {
      activity.sdkEvent(key, { type: 'subagent.completed', data: { agentName: 'agent-test', toolCallId: 'call' } });
      return 'late result';
    },
  };
  const run = generateApprovedTests(runtime, { project_name: 'p', change_id: 'c' }, 's', () => deferredVerify.promise);
  await Promise.resolve();
  cycle = 0;
  activity.interruptAll();
  deferredVerify.resolve({ catalog_status: 'verified', test_count: 1, tasks: [{ tests: [{}] }] });
  await assert.rejects(run, /desactivó|cancel/i);
});
