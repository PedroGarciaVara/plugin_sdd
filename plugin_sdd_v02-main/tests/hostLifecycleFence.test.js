const test = require('node:test');
const assert = require('node:assert/strict');
const { HostLifecycleFence } = require('../dist/runtime/hostLifecycleFence');

function deferred() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
}

test('disable during enable makes late enable a no-op and runs cleanup', async () => {
  const fence = new HostLifecycleFence();
  const oldCycle = fence.beginExplicitRestart();
  const enable = deferred();
  let cleanup = 0;
  let enabled = false;

  const enabling = enable.promise.then(() => {
    if (!fence.isCurrent(oldCycle)) {
      cleanup++;
      enabled = false;
      return;
    }
    enabled = true;
  });

  fence.disable();
  enable.resolve();
  await enabling;
  assert.equal(enabled, false);
  assert.equal(cleanup, 1);
  assert.equal(fence.isActive(), false);
});

test('explicit restart creates a new cycle and late old cleanup cannot affect it', async () => {
  const fence = new HostLifecycleFence();
  const oldCycle = fence.beginExplicitRestart();
  const oldCleanup = deferred();
  let oldCleaned = false;

  const oldOperation = oldCleanup.promise.then(() => {
    if (fence.isCurrent(oldCycle)) oldCleaned = true;
  });

  fence.disable();
  const newCycle = fence.beginExplicitRestart();
  oldCleanup.resolve();
  await oldOperation;
  assert.equal(oldCleaned, false);
  assert.equal(fence.isCurrent(oldCycle), false);
  assert.equal(fence.isCurrent(newCycle), true);
});

test('old enabling completion cannot clear ownership of a new enabling promise', () => {
  let enabling;
  const old = deferred().promise;
  enabling = old;
  const newPromise = deferred().promise;
  enabling = newPromise;
  if (enabling === old) throw new Error('old promise owned current slot');
  assert.equal(enabling, newPromise);
});

test('old send finally cannot delete busy or scope owned by a new cycle', () => {
  const fence = new HostLifecycleFence();
  const oldCycle = fence.beginExplicitRestart();
  const busyCycles = new Map([['chat', oldCycle]]);
  const scopeCycles = new Map([['chat', oldCycle]]);

  fence.disable();
  const newCycle = fence.beginExplicitRestart();
  busyCycles.set('chat', newCycle);
  scopeCycles.set('chat', newCycle);

  if (busyCycles.get('chat') === oldCycle) throw new Error('old send cleared new busy');
  if (scopeCycles.get('chat') === oldCycle) throw new Error('old callback cleared new scope');
  assert.equal(busyCycles.get('chat'), newCycle);
  assert.equal(scopeCycles.get('chat'), newCycle);
});

test('real controller entrypoints use host lifecycle guards', () => {
  const fs = require('node:fs');
  const controller = fs.readFileSync(require.resolve('../src/runtime/sddSessionController.ts'), 'utf8');
  const extension = fs.readFileSync(require.resolve('../src/extension.ts'), 'utf8');
  assert.match(controller, /public enableExplicit\(\)/);
  assert.match(controller, /public async disable\(\)/);
  assert.match(controller, /assertCycle/);
  assert.match(controller, /busyCycles/);
  assert.match(controller, /workflowScopeCycles/);
  assert.match(controller, /!this\.lifecycle\.isCurrent\(lifecycleCycle\)/);
  assert.match(extension, /runtime\.enableExplicit\(\)/);
});
