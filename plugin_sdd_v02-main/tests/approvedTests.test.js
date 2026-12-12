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

test('coverage classifier accepts only the exact host Error code', () => {
  const { isRepairableTestCoverageDiagnostic } = require('../dist/runtime/approvedTests');
  assert.equal(isRepairableTestCoverageDiagnostic(new Error('TEST_COVERAGE_INCOMPLETE: TASK-CLI-HOLA-01')), true);
  assert.equal(isRepairableTestCoverageDiagnostic(new Error('TEST_COVERAGE_INCOMPLETE: required-network-policy')), true);
  for (const value of [
    'TEST_COVERAGE_INCOMPLETE',
    { code: 'TEST_COVERAGE_INCOMPLETE' },
    new Error('prefix TEST_COVERAGE_INCOMPLETE'),
    new Error('TEST_COVERAGE_INCOMPLETE suffix'),
    new Error('TEST_COVERAGE_INCOMPLETE'),
    new Error('TEST_CATALOG_POLICY_CONFLICT: TEST_COVERAGE_INCOMPLETE'),
    new Error('SDK send failed: TEST_COVERAGE_INCOMPLETE'),
    new Error('offline'),
    new Error('TEST_COVERAGE_INCOMPLETE policy'),
  ]) assert.equal(isRepairableTestCoverageDiagnostic(value), false);
});

test('repair requires fresh delegation and never treats an SDK error as host coverage', async () => {
  for (const sdkFailure of [false, true]) {
    const activity = new AgentActivityStore();
    let sends = 0, verifies = 0;
    const runtime = { activity, enable: async () => {}, send: async (_prompt, key) => {
      sends++;
      if (sdkFailure) throw new Error('TEST_COVERAGE_INCOMPLETE: TASK-CLI-HOLA-01');
      if (sends === 1) activity.sdkEvent(key, { type: 'subagent.completed',
        data: { agentName: 'agent-test', toolCallId: 'original' } });
      return 'response without new delegation evidence';
    } };
    await assert.rejects(generateApprovedTests(runtime, { project_name: 'p', change_id: 'c' }, 's', async () => {
      verifies++;
      throw new Error('TEST_COVERAGE_INCOMPLETE: TASK-CLI-HOLA-01');
    }), sdkFailure ? /TEST_COVERAGE_INCOMPLETE/ : /No se observó/);
    assert.equal(sends, sdkFailure ? 1 : 2);
    assert.equal(verifies, sdkFailure ? 0 : 1);
  }
});

test('cancelled host verification cannot overwrite interrupted activity or dispatch repair', async () => {
  let rejectVerify, entered;
  const pending = new Promise((_resolve, reject) => { rejectVerify = reject; });
  const started = new Promise(resolve => { entered = resolve; });
  const activity = new AgentActivityStore();
  let cycle = 1, sends = 0, firstKey;
  const runtime = { activity, enable: async () => {},
    captureHostLifecycleCycle: () => cycle, isHostLifecycleCycleCurrent: value => value === cycle,
    send: async (_prompt, key) => {
      sends++; firstKey = key;
      activity.sdkEvent(key, { type: 'subagent.completed', data: { agentName: 'agent-test', toolCallId: 'first' } });
      return 'done';
    } };
  const run = generateApprovedTests(runtime, { project_name: 'p', change_id: 'c' }, 's', () => {
    entered(); return pending;
  });
  await started;
  cycle = 0; activity.interruptAll();
  rejectVerify(new Error('TEST_COVERAGE_INCOMPLETE: TASK-CLI-HOLA-01'));
  await assert.rejects(run, /desactivó|cancel/i);
  assert.equal(sends, 1);
  assert.equal(activity.get(firstKey).status, 'interrupted');
});

test('disable between coverage failure and repair prevents a new attempt', async () => {
  const activity = new AgentActivityStore();
  let cycle = 1, sends = 0;
  activity.subscribe(() => {
    if (cycle === 1 && activity.list().some(row => /Se lanzará reparación fresca/.test(row.message))) {
      cycle = 0; activity.interruptAll();
    }
  });
  const runtime = { activity, enable: async () => {},
    captureHostLifecycleCycle: () => cycle, isHostLifecycleCycleCurrent: value => value === cycle,
    send: async (_prompt, key) => {
      sends++;
      activity.sdkEvent(key, { type: 'subagent.completed', data: { agentName: 'agent-test', toolCallId: 'first' } });
      return 'done';
    } };
  await assert.rejects(generateApprovedTests(runtime, { project_name: 'p', change_id: 'c' }, 's', async () => {
    throw new Error('TEST_COVERAGE_INCOMPLETE: TASK-CLI-HOLA-01');
  }), /desactivó|cancel/i);
  assert.equal(sends, 1);
  assert.equal(activity.list().length, 1);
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

test('coverage verification repairs once with fresh agent-test delegation and then verifies again', async () => {
  const activity = new AgentActivityStore();
  const calls = [];
  let verifyCalls = 0;
  const runtime = {
    activity,
    enable: async () => {},
    send: async (prompt, key) => {
      calls.push({ prompt, key });
      activity.sdkEvent(key, { type: 'subagent.started', data: { agentName: 'agent-test', toolCallId: `call-${calls.length}` } });
      activity.sdkEvent(key, { type: 'subagent.completed', data: { agentName: 'agent-test', toolCallId: `call-${calls.length}` } });
      return 'delegation completed';
    },
  };
  await generateApprovedTests(runtime, { project_name: 'p', change_id: 'c' }, 's', async () => {
    verifyCalls++;
    if (verifyCalls === 1) throw new Error('TEST_COVERAGE_INCOMPLETE: TASK-CLI-HOLA-01');
    return { catalog_status: 'verified', test_count: 2, tasks: [
      { task_id: 'TASK-CLI-HOLA-01', tests: [{}] },
      { task_id: 'TASK-SUMA-02', tests: [{}] },
    ] };
  });
  assert.equal(calls.length, 2);
  assert.equal(verifyCalls, 2);
  assert.notEqual(calls[0].key, calls[1].key);
  assert.match(calls[1].prompt, /Cobertura literal primaria/);
  assert.match(calls[1].prompt, /additional_task_ids/);
  assert.match(activity.get(calls[1].key).message, /cobertura verificada|registrados/i);
  assert.equal(activity.get(calls[0].key).status, 'blocked');
  assert.match(activity.get(calls[0].key).message, /Se lanzará reparación fresca 1\/2/);
  const repairData = JSON.parse(calls[1].prompt.slice(calls[1].prompt.lastIndexOf('\n') + 1));
  assert.equal(repairData.host_diagnostic.code, 'TEST_COVERAGE_INCOMPLETE');
  assert.equal(repairData.host_diagnostic.exact, 'TEST_COVERAGE_INCOMPLETE: TASK-CLI-HOLA-01');
  assert.equal(repairData.attempt, 1);
});

test('coverage repair stops at two repairs and does not retry offline or policy errors', async () => {
  for (const [mode, pattern] of [
    ['offline', /offline|desconectad/i],
    ['policy', /policy|política/i],
  ]) {
    const activity = new AgentActivityStore();
    let sends = 0;
    const runtime = {
      activity,
      enable: async () => {},
      send: async (prompt, key) => {
        sends++;
        activity.sdkEvent(key, { type: 'subagent.completed', data: { agentName: 'agent-test', toolCallId: `${mode}-${sends}` } });
        return 'completed';
      },
    };
    await assert.rejects(generateApprovedTests(runtime, { project_name: 'p', change_id: 'c' }, 's',
      async () => { throw new Error(mode === 'offline' ? 'MCP offline' : 'TEST_CATALOG_POLICY_CONFLICT: policy'); }), pattern);
    assert.equal(sends, 1);
  }

  const activity = new AgentActivityStore();
  let sends = 0;
  let verifies = 0;
  const runtime = {
    activity,
    enable: async () => {},
    send: async (prompt, key) => {
      sends++;
      activity.sdkEvent(key, { type: 'subagent.completed', data: { agentName: 'agent-test', toolCallId: `limit-${sends}` } });
      return 'completed';
    },
  };
  await assert.rejects(generateApprovedTests(runtime, { project_name: 'p', change_id: 'c' }, 's',
    async () => {
      verifies++;
      throw new Error('TEST_COVERAGE_INCOMPLETE: TASK-CLI-HOLA-01');
    }), /límite de 2 reparaciones/i);
  assert.equal(sends, 3);
  assert.equal(verifies, 3);
});

test('disable during repair verify cancels before another delegation', async () => {
  const deferredVerify = (() => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; })();
  const activity = new AgentActivityStore();
  let cycle = 1;
  let sends = 0;
  const keys = [];
  const runtime = {
    activity,
    enable: async () => {},
    captureHostLifecycleCycle: () => cycle,
    isHostLifecycleCycleCurrent: value => value === cycle,
    send: async (prompt, key) => {
      sends++;
      keys.push(key);
      activity.sdkEvent(key, { type: 'subagent.completed', data: { agentName: 'agent-test', toolCallId: `repair-${sends}` } });
      return 'completed';
    },
  };
  let verifies = 0;
  const run = generateApprovedTests(runtime, { project_name: 'p', change_id: 'c' }, 's', () => {
    verifies++;
    return verifies === 1
      ? Promise.reject(new Error('TEST_COVERAGE_INCOMPLETE: TASK-CLI-HOLA-01'))
      : deferredVerify.promise;
  });
  await new Promise(resolve => setImmediate(resolve));
  cycle = 0;
  activity.interruptAll();
  deferredVerify.resolve({ catalog_status: 'verified', test_count: 1, tasks: [{ task_id: 't', tests: [{}] }] });
  await assert.rejects(run, /desactivó|cancel/i);
  assert.equal(sends, 2);
  const repairRow = activity.get(keys[1]);
  assert.equal(repairRow?.status, 'interrupted');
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
