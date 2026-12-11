const test = require('node:test');
const assert = require('node:assert/strict');
const { generateApprovedSpecifications } = require('../dist/runtime/approvedSpecifications');
const { AgentActivityStore } = require('../dist/runtime/agentActivity');
const snapshot = {
  project_name: 'project', change_id: 'change', change_key: 'CH-1', change_version: 3,
  requirements: [{ requirement_id: 'req', version: 2, description: 'private body' }],
};
function fixture(options = {}) {
  const calls = [], activity = new AgentActivityStore();
  return { calls, runtime: { activity,
    enable: async () => { calls.push('enable'); if (options.offline) throw new Error('offline'); },
    send: async (prompt, key) => {
      calls.push({ prompt, key });
      if (options.busy) throw new Error('busy');
      if (!options.noDelegate) for (const type of ['subagent.started', 'subagent.completed']) {
        activity.sdkEvent(key, { type, data: { agentName: 'sdd-requirements', toolCallId: 'call' } });
      }
      return 'SPEC-1';
    },
  } };
}
test('approval dispatches scoped task, observes delegation and verifies persisted specs', async () => {
  const { calls, runtime } = fixture(); let verified = false;
  const result = await generateApprovedSpecifications(runtime, snapshot, 'event-1', async () => { verified = true; return ['spec']; });
  assert.equal(result, 'SPEC-1'); assert.equal(verified, true);
  assert.equal(calls[0], 'enable'); assert.equal(calls[1].key, 'approved-specifications:event-1');
  const locator = JSON.parse(calls[1].prompt.split('\n').at(-1));
  assert.deepEqual(locator.requirements, [{ requirement_id: 'req', version: 2 }]);
  assert.equal(locator.approval_event_id, 'event-1');
  assert.doesNotMatch(calls[1].prompt, /private body/);
  assert.match(calls[1].prompt, /mcp-sdd-get_spec_context/);
  assert.match(calls[1].prompt, /herramienta task/);
  assert.match(calls[1].prompt, /no crees planes ni tareas/);
  assert.match(calls[1].prompt, /tasks_independent=true/);
  assert.equal(runtime.activity.get(calls[1].key).status, 'completed');
});
test('failed harness preflight prevents dispatch and appears blocked', async () => {
  const { calls, runtime } = fixture({ offline: true });
  await assert.rejects(generateApprovedSpecifications(runtime, snapshot, 'e', async () => ['spec']), /offline/);
  assert.equal(calls.length, 1); assert.equal(runtime.activity.get('approved-specifications:e').status, 'blocked');
});
test('coordinator reply without real delegation cannot report success', async () => {
  const { runtime } = fixture({ noDelegate: true }); let verified = false;
  await assert.rejects(generateApprovedSpecifications(runtime, snapshot, 'e', async () => { verified = true; return ['spec']; }), /No se observó/);
  assert.equal(verified, false); assert.equal(runtime.activity.get('approved-specifications:e').status, 'blocked');
});
test('completed subagent without persisted specs cannot report success', async () => {
  const { runtime } = fixture();
  await assert.rejects(generateApprovedSpecifications(runtime, snapshot, 'e', async () => []), /no devolvió specs/);
  assert.equal(runtime.activity.get('approved-specifications:e').status, 'blocked');
});
test('verification and SDK failures remain visible', async () => {
  for (const options of [{ busy: true }, {}]) {
    const { runtime } = fixture(options);
    await assert.rejects(generateApprovedSpecifications(runtime, snapshot, 'e', async () => { throw new Error('stale approval'); }), /busy|stale approval/);
    assert.equal(runtime.activity.get('approved-specifications:e').status, 'blocked');
  }
});
test('persisted specs dispatch planning only after host verification succeeds', async () => {
  const { runtime } = fixture(); const order = [];
  await generateApprovedSpecifications(runtime, snapshot, 'event-plan', async () => { order.push('verified'); return ['one', 'two']; },
    async ids => { order.push('planned'); assert.deepEqual(ids, ['one', 'two']); });
  assert.deepEqual(order, ['verified', 'planned']);
});

test('late completed subagent and late verification cannot advance after disable', async () => {
  const deferredSend = (() => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; })();
  const activity = new AgentActivityStore();
  let cycle = 1;
  let verified = false;
  let planned = false;
  const runtime = {
    activity,
    enable: async () => {},
    captureHostLifecycleCycle: () => cycle,
    isHostLifecycleCycleCurrent: value => value === cycle,
    send: async (_prompt, key) => {
      const value = await deferredSend.promise;
      if (cycle === 1) activity.sdkEvent(key, { type: 'subagent.completed', data: { agentName: 'sdd-requirements', toolCallId: 'late' } });
      return value;
    },
  };
  const run = generateApprovedSpecifications(runtime, snapshot, 'cancelled', async () => {
    verified = true;
    return ['spec'];
  }, async () => { planned = true; });
  await Promise.resolve();
  cycle = 0;
  activity.interruptAll();
  deferredSend.resolve('late SDK completion');
  await assert.rejects(run, /desactivó|cancel/i);
  assert.equal(verified, false);
  assert.equal(planned, false);
});
