const test = require('node:test');
const assert = require('node:assert/strict');
const { bindWorkflowScope, dispatchWorkflow } = require('../dist/runtime/workflowScope');
const scope = { project_name: 'selected-project', change_id: 'selected-change', specification_id: 'selected-spec' };
const call = (config,toolName,payload) => config.hooks.onPreToolUse({toolName,toolArgs:{payload}}, {sessionId:'host'});

test('a redundant hallucinated project UUID cannot override the host project locator', async () => {
  const payload = {project_name:'selected-project',project_id:'mistyped',local_path:'/other',gitlab_repository_url:'other',change_id:'selected-change'};
  const config = bindWorkflowScope({},scope);
  const result = await call(config,'mcp-sdd-resolve_project',payload);
  assert.deepEqual(result.modifiedArgs.payload,{project_name:'selected-project',change_id:'selected-change'});
  assert.equal(payload.project_id,'mistyped');
  const byIdOnly = await call(config,'mcp-sdd-get_task_context',{project_id:'mistyped',task_id:'task'});
  assert.equal(byIdOnly.modifiedArgs.payload.project_name,scope.project_name);
  assert.equal(byIdOnly.modifiedArgs.payload.task_id,'task');
});
test('phase scope rejects cross-project/change/spec calls and unrelated creation', async () => {
  const config = bindWorkflowScope({},scope);
  for(const payload of [{project_name:'other'},{change_id:'other'},{specification_id:'other'}]) {
    assert.equal((await call(config,'mcp-sdd-get_specification',payload)).permissionDecision,'deny');
  }
  for(const tool of ['register_project','create_change']) assert.equal((await call(config,'mcp-sdd-'+tool,{})).permissionDecision,'deny');
  const alias = await call(config,'mcp-sdd-get_specification',{spec_id:scope.specification_id});
  assert.equal(alias.modifiedArgs.payload.specification_id,scope.specification_id);
  assert.equal(alias.modifiedArgs.payload.spec_id,undefined);
});
test('scope binding preserves earlier denials, filesystem hooks and immutable phase identity', async () => {
  const denial = {permissionDecision:'deny',permissionDecisionReason:'existing policy'};
  const rejected = bindWorkflowScope({hooks:{onPreToolUse:()=>denial}},scope);
  assert.equal(await call(rejected,'mcp-sdd-list_tasks',{}),denial);
  const mutable = {...scope}; const config = bindWorkflowScope({},mutable); mutable.project_name='changed';
  assert.equal((await call(config,'mcp-sdd-list_tasks',{})).modifiedArgs.payload.project_name,scope.project_name);
  assert.equal(await call(config,'apply_patch',{}),undefined);
});
test('workflow dispatch uses the fresh scoped session path when available', async () => {
  const runtime = {send:async()=>{throw new Error('unscoped path');},sendWorkflow:async function(prompt,key,value){
    assert.equal(this,runtime);assert.equal(prompt,'prompt');assert.equal(key,'key');assert.deepEqual(value,scope);return 'scoped';
  }};
  assert.equal(await dispatchWorkflow(runtime,'prompt','key',scope),'scoped');
  assert.equal(await dispatchWorkflow({send:async()=> 'fallback'},'prompt','key',scope),'fallback');
});

test('delegation receives the literal active request without mutating arguments or another session',async()=>{
 const {bindDelegationSource}=require('../dist/runtime/workflowScope');
 const sources=new Map([['host','Exactamente DOS tareas y UNA spec; no crear spec aún.']]);
 const config=bindDelegationSource({},id=>sources.get(id));
 const args={prompt:'Crear dos scripts',agent_type:'sdd-requirements'};
 const result=await config.hooks.onPreToolUse({toolName:'task',toolArgs:args},{sessionId:'host'});
 assert.ok(result.modifiedArgs.prompt.includes(JSON.stringify(sources.get('host'))));
 assert.equal(args.prompt,'Crear dos scripts');assert.equal(result.modifiedArgs.agent_type,'sdd-requirements');
 assert.equal(await config.hooks.onPreToolUse({toolName:'task',toolArgs:args},{sessionId:'other'}),undefined);
 sources.delete('host');
 assert.equal(await config.hooks.onPreToolUse({toolName:'task',toolArgs:args},{sessionId:'host'}),undefined);
 const denial={permissionDecision:'deny'};
 const denied=bindDelegationSource({hooks:{onPreToolUse:()=>denial}},()=> 'original');
 assert.equal(await denied.hooks.onPreToolUse({toolName:'task',toolArgs:args},{sessionId:'host'}),denial);
});
