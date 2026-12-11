const test = require('node:test');
const assert = require('node:assert/strict');
const { generateApprovedTaskPlan } = require('../dist/runtime/approvedTaskPlans');
const { AgentActivityStore } = require('../dist/runtime/agentActivity');
const locator = { project_name: 'project', change_id: 'change' };
const spec = { specification_id: 'spec', specification_digest: 'a'.repeat(64) };
function fixture(delegate = true) {
  const activity = new AgentActivityStore(), calls = [];
  return { calls, runtime: { activity, enable: async () => calls.push('enable'), send: async (prompt, key) => {
    calls.push({ prompt, key });
    if (delegate) for (const type of ['subagent.started', 'subagent.completed']) activity.sdkEvent(key,
      { type, data: { agentName: 'sdd-task-plan', toolCallId: 'delegation' } });
    return 'Model says completed';
  } } };
}
test('planning observes real delegation then verifies persisted plan and tasks', async () => {
  const { runtime, calls } = fixture(); let verified = 0;
  await generateApprovedTaskPlan(runtime, locator, spec, async () => { verified++; return { task_plan_id: 'plan', task_ids: ['one', 'two'] }; });
  assert.equal(verified, 1);
  assert.equal(runtime.activity.get(calls[1].key).status, 'completed');
  assert.deepEqual(JSON.parse(calls[1].prompt.split('\n').at(-1)), { ...locator, specification_id: spec.specification_id });
  assert.match(calls[1].prompt, /atómicas/);
  assert.doesNotMatch(calls[1].prompt, /aaaaaaaaaaaaaaaa/);
  assert.match(calls[1].prompt, /sin aprobación humana/);
  assert.match(calls[1].prompt, /create_task_dependency/);
  assert.match(calls[1].prompt, /tasks_independent es true/);
  assert.match(calls[1].prompt, /prueba final conjunta/);
});
test('text-only completion, missing tasks and stale specification remain blocked', async () => {
  for (const mode of ['no-delegate', 'empty', 'stale']) {
    const { runtime, calls } = fixture(mode !== 'no-delegate');
    await assert.rejects(generateApprovedTaskPlan(runtime, locator, spec, async () => {
      if (mode === 'stale') throw new Error('Specification changed');
      return { task_plan_id: 'plan', task_ids: [] };
    }), /No se observó|Sin plan|changed/);
    assert.equal(runtime.activity.get(calls[1].key).status, 'blocked');
  }
});
test('a retry requires fresh delegation evidence instead of reusing the previous completion', async () => {
  const { runtime, calls } = fixture();
  const verify = async () => ({ task_plan_id: 'plan', task_ids: ['one'] });
  await generateApprovedTaskPlan(runtime, locator, spec, verify);
  const firstKey = calls[1].key;
  runtime.send = async (prompt, key) => { calls.push({ prompt, key }); return 'Already complete'; };
  await assert.rejects(generateApprovedTaskPlan(runtime, locator, spec, verify), /No se observó/);
  assert.notEqual(calls.at(-1).key, firstKey);
});
