const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { IsolatedCheckBroker, validateCheckDefinitions } = require('../dist/runtime/isolatedCheckBroker');

const available = process.platform === 'linux' && fs.existsSync('/usr/bin/bwrap');

test('check definitions reject untrusted shape and executable paths', () => {
  assert.throws(() => validateCheckDefinitions([{ id: 'x', argv: ['/workspace/run'], timeoutMs: 1000 }]));
  assert.throws(() => validateCheckDefinitions([{ id: 'x', argv: ['/usr/bin/python3'], timeoutMs: 0 }]));
  assert.throws(() => validateCheckDefinitions([{ id: 'x', argv: ['/usr/bin/python3'], timeoutMs: 1000 },
    { id: 'x', argv: ['/usr/bin/python3'], timeoutMs: 1000 }]));
});

test('isolated checks read workspace, deny host access/network/writes, persist receipt and cancel', { skip: !available }, async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'sdd-broker-'));
  const workspace = path.join(root, 'workspace');
  const receipts = path.join(root, 'receipts');
  const outside = path.join(root, 'outside.txt');
  await fsp.mkdir(workspace);
  await fsp.writeFile(path.join(workspace, 'inside.txt'), 'visible');
  await fsp.writeFile(outside, 'protected');
  await fsp.symlink(outside, path.join(workspace, 'outside-link'));
  const probe = `import os,socket,json
def attempt(fn):
 try: fn(); return 'allowed'
 except Exception: return 'denied'
result={'inside':open('/workspace/inside.txt').read(),'host_env':os.getenv('MCP_SDD_HOST_DATABASE_URL'),'outside_read':attempt(lambda:open('/workspace/outside-link').read()),'outside_write':attempt(lambda:open(${JSON.stringify(outside)},'w').write('changed')),'workspace_write':attempt(lambda:open('/workspace/new-file','w').write('changed')),'host_home':os.path.exists('/home/pedro/.config'),'network':attempt(lambda:socket.create_connection(('1.1.1.1',53),0.5))}
print(json.dumps(result))`;
  const checks = validateCheckDefinitions([
    { id: 'probe', argv: ['/usr/bin/python3', '-c', probe], timeoutMs: 5000 },
    { id: 'sleep', argv: ['/usr/bin/python3', '-c', 'import time;time.sleep(10)'], timeoutMs: 100 },
    { id: 'cancel', argv: ['/usr/bin/python3', '-c', 'import time;time.sleep(10)'], timeoutMs: 5000 },
  ]);
  const broker = new IsolatedCheckBroker(workspace, receipts, checks);
  process.env.MCP_SDD_HOST_DATABASE_URL = 'must-stay-outside';
  try {
    await assert.rejects(() => broker.run('unknown', 'task-1'));
    await assert.rejects(() => broker.run('probe', 'task-1'), /simbólicos/);
    await fsp.unlink(path.join(workspace, 'outside-link'));
    const receipt = await broker.run('probe', 'task-1');
    assert.equal(receipt.outcome, 'passed', receipt.stderr);
    const observed = JSON.parse(receipt.stdout);
    assert.deepEqual(observed, {
      inside: 'visible', host_env: null, outside_read: 'denied', outside_write: 'denied',
      workspace_write: 'denied', host_home: false, network: 'denied',
    });
    assert.equal(await fsp.readFile(outside, 'utf8'), 'protected');
    assert.equal(fs.existsSync(path.join(workspace, 'new-file')), false);
    assert.deepEqual(await broker.get(receipt.runId), receipt);
    assert.equal((await fsp.stat(path.join(receipts, `${receipt.runId}.json`))).mode & 0o777, 0o600);
    assert.equal((await broker.run('sleep', 'task-1')).outcome, 'timeout');
    const controller = new AbortController();
    const pending = broker.run('cancel', 'task-1', controller.signal);
    setTimeout(() => controller.abort(), 50);
    assert.equal((await pending).outcome, 'cancelled');
  } finally {
    delete process.env.MCP_SDD_HOST_DATABASE_URL;
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test('scoped receipts use the same canonical ordering as the host backend', { skip: !available }, async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'sdd-broker-order-'));
  const workspace = path.join(root,'workspace');
  try {
    await fsp.mkdir(workspace);
    await fsp.writeFile(path.join(workspace,'a.py'),'a');
    await fsp.writeFile(path.join(workspace,'z.py'),'z');
    const broker = new IsolatedCheckBroker(workspace,path.join(root,'receipts'),
      [{id:'probe',argv:['/usr/bin/true'],timeoutMs:1000}],['z.py','a.py']);
    const receipt = await broker.run('probe','task-1');
    assert.equal(receipt.outcome,'passed');
    assert.deepEqual(receipt.snapshotPaths,['a.py','z.py']);
  } finally { await fsp.rm(root,{recursive:true,force:true}); }
});
