const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { validateExecutionProjects, selectExecutionConfiguration, checksForTask, taskOutputPaths } = require('../dist/runtime/executionConfiguration');
const { workspaceManifest, freezeWorkspace, normalizeSnapshotPaths } = require('../dist/runtime/workspaceSnapshot');
const { decideScheduledTaskPermission } = require('../dist/runtime/permissionPolicy');
const check = { id: 'hello', argv: ['/usr/bin/python3', '-B', '-c', 'print("checked")'], timeoutMs: 2000, taskKeys: ['HELLO'] };
test('project checks are scoped to workspace and task, with no silent fallback', () => {
 const projects = validateExecutionProjects([{ projectName: 'project', workspace: '/tmp/project', snapshotPaths: ['src'], checks: [check] }]);
 assert.equal(selectExecutionConfiguration(projects,'project','/tmp/project',[]).checks[0].id,'hello');
 assert.throws(()=>selectExecutionConfiguration(projects,'project','/tmp/other',[]),/workspace/);
 assert.throws(()=>selectExecutionConfiguration(projects,'missing','/tmp/project',[]),/Configura/);
 assert.equal(checksForTask([check],{task_key:'HELLO'}).length,1);
 assert.throws(()=>checksForTask([check],{task_key:'OTHER'}),/No hay checks/);
 assert.deepEqual(taskOutputPaths({expected_outputs:[{path:'src/hello.py'}]},['src']),['src/hello.py']);
 assert.throws(()=>taskOutputPaths({expected_outputs:[{path:'../private'}]},['src']),/relativas/);
 assert.throws(()=>taskOutputPaths({expected_outputs:[{path:'other/hello.py'}]},['src']),/fuera/);
});
test('scoped snapshots include only declared inputs and still reject selected symlinks', async () => {
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'sdd-scope-'));
 const store=await fs.mkdtemp(path.join(os.tmpdir(),'sdd-scope-receipts-'));
 try {
  await fs.mkdir(path.join(root,'src'));await fs.writeFile(path.join(root,'src/code.py'),'print("hello")');
  await fs.symlink('/etc',path.join(root,'node_modules'));
  const a=await workspaceManifest(root,undefined,['src']);
  await fs.writeFile(path.join(root,'unrelated.vsix'),'generated');
  assert.equal((await workspaceManifest(root,undefined,['src'])).digest,a.digest);
  const frozen=await freezeWorkspace(root,store,['src']);
  try {assert.equal(await fs.readFile(path.join(frozen.path,'src/code.py'),'utf8'),'print("hello")');await assert.rejects(fs.access(path.join(frozen.path,'unrelated.vsix')));}
  finally {await frozen.dispose();}
  await fs.writeFile(path.join(root,'src/code.py'),'changed');
  assert.notEqual((await workspaceManifest(root,undefined,['src'])).digest,a.digest);
  await fs.symlink('/etc/passwd',path.join(root,'src/escape'));await assert.rejects(workspaceManifest(root,undefined,['src']),/simbólicos/);
 } finally {await fs.rm(root,{recursive:true,force:true});await fs.rm(store,{recursive:true,force:true});}
 for(const value of [['../src'],['/src'],['src','src/file'],['src','src'],['.git']])assert.throws(()=>normalizeSnapshotPaths(value));
});
test('scheduled worker writes are confined to its declared output, including missing directories',()=>{
 const write=fileName=>({kind:'write',fileName});
 assert.equal(decideScheduledTaskPermission(write('/tmp/project/src/hello.py'),['/tmp/project'],'/tmp/project',['src/hello.py']).kind,'approve-once');
 assert.equal(decideScheduledTaskPermission(write('src/hello.py'),['/tmp/project'],'/tmp/project',['src/hello.py']).kind,'approve-once');
 assert.equal(decideScheduledTaskPermission(write('/tmp/project/src/sum.py'),['/tmp/project'],'/tmp/project',['src/hello.py']).kind,'reject');
 assert.equal(decideScheduledTaskPermission(write('../private'),['/tmp/project'],'/tmp/project',['src/hello.py']).kind,'reject');
});
test('host prepares output parents without implementing files and rejects symlinked outputs',async()=>{
 const {prepareTaskOutputDirectories}=require('../dist/runtime/executionConfiguration');
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'sdd-output-'));
 try {
  await prepareTaskOutputDirectories(root,['src/nested/hello.py']);
  assert.ok((await fs.stat(path.join(root,'src/nested'))).isDirectory());
  await assert.rejects(fs.access(path.join(root,'src/nested/hello.py')));
  await fs.symlink(path.join(root,'src/nested'),path.join(root,'alias'));
  await assert.rejects(prepareTaskOutputDirectories(root,['alias/hello.py']),/symlinks/);
  assert.equal(decideScheduledTaskPermission({kind:'write',fileName:path.join(root,'alias/hello.py')},[root],root,['alias/hello.py']).kind,'reject');
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
