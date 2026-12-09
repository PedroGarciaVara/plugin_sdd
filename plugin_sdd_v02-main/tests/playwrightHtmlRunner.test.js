const test=require('node:test'),assert=require('node:assert/strict');
const {mkdtemp,mkdir,writeFile,rm,readFile,symlink}=require('node:fs/promises');
const {join,dirname,resolve}=require('node:path');
const {tmpdir}=require('node:os');
const {createHash,randomUUID}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {verifyPlaywrightHtmlRuntime,hashRuntimeDirectory,validatePlaywrightHtmlManifest}=require('../dist/runtime/playwrightHtmlRunner');
const {TestArtifactAuthor}=require('../dist/runtime/testArtifactAuthor');
const {preparedTestCheck,initialTestResult}=require('../dist/runtime/preparedTestRunner');
const {IsolatedCheckBroker}=require('../dist/runtime/isolatedCheckBroker');
const node=process.env.SDD_TEST_NODE22,chrome=process.env.SDD_TEST_CHROMIUM;
async function runtime(){
 const playwright=dirname(require.resolve('playwright/package.json')),core=dirname(require.resolve('playwright-core/package.json'));
 return verifyPlaywrightHtmlRuntime({nodePath:node,nodeSha256:createHash('sha256').update(await readFile(node)).digest('hex'),nodeVersion:execFileSync(node,['--version'],{encoding:'utf8'}).trim(),
  playwrightPath:playwright,playwrightSha256:await hashRuntimeDirectory(playwright),playwrightCorePath:core,playwrightCoreSha256:await hashRuntimeDirectory(core),playwrightVersion:require('playwright/package.json').version,
  chromiumPath:chrome,chromiumSha256:await hashRuntimeDirectory(dirname(chrome)),chromiumVersion:execFileSync(chrome,['--version'],{encoding:'utf8'}).trim()});
}
test('manifest forbids executable instructions, empty assertions, external and unauthorized targets',()=>{
 const good={version:1,target:'page.html',assertions:[{type:'title',value:'Example'}]};
 assert.deepEqual(validatePlaywrightHtmlManifest(good,['page.html']),good);
 for(const value of [{...good,target:'../page.html'},{...good,target:'http://localhost/page.html'},{...good,target:'other.html'},{...good,assertions:[]},{...good,code:'process.exit(0)'},{...good,assertions:[{type:'evaluate',value:'1'}]}]) assert.throws(()=>validatePlaywrightHtmlManifest(value,['page.html']));
});
test('Chromium runs in Bubblewrap: missing red, DOM green/red, network isolation, target symlink rejection', {skip:!node||!chrome},async t=>{
 const work=await mkdtemp(join(tmpdir(),'sdd-html-')),receipts=await mkdtemp(join(tmpdir(),'sdd-html-receipts-'));
 t.after(()=>Promise.all([rm(work,{recursive:true,force:true}),rm(receipts,{recursive:true,force:true})]));
 let requests=0;const server=require('node:http').createServer((req,res)=>{requests++;res.end('external');});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const port=server.address().port;
 const verified=await runtime();const task=randomUUID(),revision=randomUUID();
 const author=new TestArtifactAuthor(work,task,1,[{test_revision_id:revision,runner:'playwright_html'}]);
 const artifact={...await author.write(revision,JSON.stringify({version:1,target:'page.html',assertions:[{type:'title',value:'Example'},{type:'text',value:'Hello'},{type:'visible',selector:'h1'},{type:'count',selector:'h1',expected:1}]})),authorizedOutputs:['page.html']};
 assert.ok((await readFile(join(work,artifact.path),'utf8')).startsWith('{'));
 const check=preparedTestCheck(artifact,'task','task',verified);
 const broker=new IsolatedCheckBroker(work,receipts,[check],[`tests/sdd/${task}/1`,'page.html'],verified);
 let result=await broker.run(check.id,task);assert.equal(initialTestResult(artifact,result).outcome,'failed');
 await writeFile(join(work,'page.html'),`<html><head><title>Example</title></head><body><h1>Hello</h1><img src="http://127.0.0.1:${port}/"><script>fetch("http://127.0.0.1:${port}/").then(()=>document.title="LEAK").catch(()=>{});</script></body></html>`);
 result=await broker.run(check.id,task);assert.equal(result.outcome,'passed',result.stderr);assert.equal(initialTestResult(artifact,result).tests_run,4);assert.equal(requests,0);
 await writeFile(join(work,'page.html'),'<html><title>Wrong</title><body>Wrong</body></html>');
 result=await broker.run(check.id,task);assert.equal(initialTestResult(artifact,result).outcome,'failed');
 await rm(join(work,'page.html'));await symlink('/etc/passwd',join(work,'page.html'));
 await assert.rejects(broker.run(check.id,task),/simbólicos|symlink/);
});

test('preparation and scheduler use real browser before and after the implementation fixture', {skip:!node||!chrome},async t=>{
 const {prepareTaskTests}=require('../dist/runtime/testPreparationScheduler');
 const {runExecutionScheduler}=require('../dist/runtime/executionScheduler');
 const work=await mkdtemp(join(tmpdir(),'sdd-html-flow-')),receipts=await mkdtemp(join(tmpdir(),'sdd-html-flow-receipts-'));
 t.after(()=>Promise.all([rm(work,{recursive:true,force:true}),rm(receipts,{recursive:true,force:true})]));
 const config=await runtime(),taskId=randomUUID(),revision=randomUUID();
 const task={task_id:taskId,task_key:'page',status:'ready',current_version:1,expected_outputs:[{path:'page.html'}]};
 let sealed=false,implemented=false,acquired=false,finalCount=0;
 const prepared=await prepareTaskTests({workspace:work,receiptDirectory:receipts,configurationDigest:'a'.repeat(64),
  playwrightHtmlConfig:config,tasks:[task],catalog:{tasks:[{task_id:taskId,tests:[{test_id:randomUUID(),test_revision_id:revision,digest:'b'.repeat(64),definition:{mode:'script',runner:'playwright_html',execution_stage:'task',procedure:['check title']}}]}]},
  author:async(current,tests,writer)=>{assert.equal(implemented,false);await writer.write(revision,JSON.stringify({version:1,target:'page.html',assertions:[{type:'title',value:'Example'}]}));return randomUUID();},
  bridge:async(action,data)=>{
   if(action==='test_preparation_acquire')return {generation:1,status:'generating',artifact_directory:`tests/sdd/${taskId}/1`};
   assert.equal(action,'test_preparation_seal');assert.equal(data.initial_results[0].outcome,'failed');
   assert.ok(data.artifacts[0].path.endsWith('.json'));sealed=true;return {};
  }});
 const state={run_id:randomUUID(),status:'running',fence:1};
 const result=await runExecutionScheduler({workspace:work,receiptDirectory:receipts,configurationDigest:'a'.repeat(64),
  checks:prepared.checks,snapshotPaths:prepared.snapshotPaths,playwrightHtmlRuntime:prepared.playwrightHtmlRuntime,finalTasks:[task],
  validateReceipt:receipt=>initialTestResult(prepared.artifacts[0],receipt),
  execute:async()=>{assert.equal(sealed,true);implemented=true;await writeFile(join(work,'page.html'),'<html><title>Example</title><body>Hi</body></html>');},
  bridge:async(action,data)=>{
   if(action==='execution_acquire'){if(acquired)return {...state,status:'completed'};acquired=true;return {...state,task};}
   if(action==='execution_submitted')return {...state,task:{...task,current_version:2}};
   if(action==='execution_finish')assert.equal(data.receipts[0].outcome,'passed');
   if(action==='execution_final_checks'){finalCount=data.receipts.length;return {...state,status:'completed'};}
   return state;
  }});
 assert.equal(result.status,'completed');assert.equal(finalCount,1);
});

test('missing Playwright capability blocks before reserving tests or invoking the author',async()=>{
 const {prepareTaskTests}=require('../dist/runtime/testPreparationScheduler');
 const task={task_id:randomUUID(),task_key:'page',status:'ready',expected_outputs:[{path:'page.html'}]};
 await assert.rejects(prepareTaskTests({workspace:'/tmp',receiptDirectory:'/tmp/out',configurationDigest:'a'.repeat(64),tasks:[task],
  catalog:{tasks:[{task_id:task.task_id,tests:[{test_id:randomUUID(),test_revision_id:randomUUID(),digest:'a'.repeat(64),definition:{mode:'script',runner:'playwright_html',procedure:['title']}}]}]},
  author:async()=>assert.fail('author must not start'),bridge:async()=>assert.fail('must not acquire')}),/runtime Playwright HTML completo/);
});
