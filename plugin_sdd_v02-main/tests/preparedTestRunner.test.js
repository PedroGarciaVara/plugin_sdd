const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, mkdir, writeFile, rm, symlink, readFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');
const { randomUUID, createHash } = require('node:crypto');
const { TestArtifactAuthor } = require('../dist/runtime/testArtifactAuthor');
const { preparedTestCheck, initialTestResult } = require('../dist/runtime/preparedTestRunner');
const taskId = randomUUID(), revision = randomUUID();
const source = body => `import unittest\nclass Behavior(unittest.TestCase):\n def test_behavior(self):\n  ${body}\n`;
async function sandbox(t) {
 const workspace = await mkdtemp(join(tmpdir(),'sdd-tests-'));
 t.after(()=>rm(workspace,{recursive:true,force:true}));
 return workspace;
}
test('host author chooses paths and rejects overwrite, unknown revisions and symlinks',async t=>{
 const workspace=await sandbox(t); const author=new TestArtifactAuthor(workspace,taskId,1,[revision]);
 await assert.rejects(author.write(randomUUID(),source('pass')),/no autorizado/);
 assert.throws(()=>author.artifacts(),/Faltan/);
 const file=await author.write(revision,source('self.assertEqual(2+3,5)'));
 assert.equal(file.sha256,createHash('sha256').update(await readFile(join(workspace,file.path))).digest('hex'));
 assert.deepEqual(await author.write(revision,source('self.assertEqual(2+3,5)')),file);
 await assert.rejects(author.write(revision,source('pass')),/otro contenido/);
 await mkdir(join(workspace,'outside'));
 await rm(join(workspace,'tests'),{recursive:true});
 await symlink(join(workspace,'outside'),join(workspace,'tests'));
 await assert.rejects(new TestArtifactAuthor(workspace,taskId,2,[revision]).write(revision,source('pass')));
});
test('fixed runner distinguishes green, assertion red, zero, skipped, syntax and import errors',async t=>{
 const workspace=await sandbox(t);
 const sources=[
  [source('self.assertEqual(2+3,5)'),'passed'],
  [source("self.fail('missing implementation')"),'failed'],
  ["import unittest\nclass Many(unittest.TestCase):\n def test_parameters(self):\n  for n in range(5):\n   with self.subTest(n=n): self.assertEqual(n,100)\n",'failed'],
  ['# zero tests\n','error'],
  [source("self.skipTest('not implemented')"),'error'],
  ['invalid python %\n','error'],
  ['import missing_dependency\n','error'],
 ];
 for(let generation=1;generation<=sources.length;generation++){
  const [content,expected]=sources[generation-1];
  const author=new TestArtifactAuthor(workspace,taskId,generation,[revision]);
  const artifact=await author.write(revision,content); const check=preparedTestCheck(artifact,'task');
  const actual=spawnSync(check.argv[0],check.argv.slice(1),{cwd:workspace,encoding:'utf8'});
  const receipt={runId:randomUUID(),stdout:actual.stdout,stderr:actual.stderr,outputTruncated:false,
    outcome:actual.status===0?'passed':'failed',exitCode:actual.status,signal:actual.signal,
    workspaceSnapshotSha256:'a'.repeat(64),stdoutSha256:'b'.repeat(64),stderrSha256:'c'.repeat(64)};
  if(expected==='error') assert.throws(()=>initialTestResult(artifact,receipt));
  else assert.equal(initialTestResult(artifact,receipt).outcome,expected);
 }
});
test('timeouts and forged/missing runner summaries never establish preparation',()=>{
 const artifact={test_revision_id:revision,path:`tests/sdd/${taskId}/1/test_${revision.replaceAll('-','')}.py`,sha256:''};
 for(const outcome of ['timeout','cancelled','broker_error']) assert.throws(()=>initialTestResult(artifact,{outcome}));
 assert.throws(()=>initialTestResult(artifact,{outcome:'passed',exitCode:0,stdout:'',signal:null}),/MISSING/);
 assert.throws(()=>preparedTestCheck({...artifact,path:'../test.py'},'task'));
});

test('many missing-product subtests remain functional red within the real broker receipt limit',async t=>{
 const {IsolatedCheckBroker}=require('../dist/runtime/isolatedCheckBroker');
 const workspace=await sandbox(t);const receipts=await mkdtemp(join(tmpdir(),'sdd-bounded-receipts-'));
 t.after(()=>rm(receipts,{recursive:true,force:true}));
 const author=new TestArtifactAuthor(workspace,taskId,1,[revision]);
 const content=`import pathlib,unittest\nclass Missing(unittest.TestCase):\n def test_parameters(self):\n  for n in range(50):\n   with self.subTest(n=n):\n    self.assertTrue(pathlib.Path('product/missing.py').is_file(), 'missing implementation '+ '😀'*1500)\n`;
 const artifact=await author.write(revision,content);const check=preparedTestCheck(artifact,'task');
 const receipt=await new IsolatedCheckBroker(workspace,receipts,[check],[`tests/sdd/${taskId}/1`,'product/missing.py']).run(check.id,taskId);
 assert.equal(receipt.outputTruncated,false);assert.equal(receipt.outcome,'failed');
 assert.ok(Buffer.byteLength(receipt.stderr)<16*1024);
 assert.match(receipt.stderr,/Additional diagnostics omitted: 38/);
 const summary=JSON.parse(receipt.stdout.trim().replace('__SDD_TEST_RESULT__',''));
 assert.equal(summary.failures,50);assert.equal(summary.errors,0);
 assert.equal(initialTestResult(artifact,receipt).classification,'functional');
 assert.throws(()=>initialTestResult(artifact,{...receipt,outputTruncated:true}),/INFRASTRUCTURE/);
});
