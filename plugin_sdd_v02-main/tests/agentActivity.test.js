const test = require('node:test');
const assert = require('node:assert/strict');
const { AgentActivityStore } = require('../dist/runtime/agentActivity');
test('SDK events correlate overlapping subagents by call and preserve session isolation', () => {
 const store = new AgentActivityStore();let changed=0;store.subscribe(()=>changed++);
 store.start('a','A');store.start('b','B');
 store.update('a','sending','Sent','sdk-a');
 store.sdkEvent('a',{type:'subagent.started',data:{toolCallId:'1',agentName:'sdd-requirements'}});
 store.sdkEvent('a',{type:'subagent.started',data:{toolCallId:'2',agentName:'sdd-requirements'}});
 store.sdkEvent('a',{type:'subagent.completed',data:{toolCallId:'1',agentName:'sdd-requirements'}});
 assert.deepEqual(store.get('a').agents.map(a=>a.status),['completed','running']);
 assert.equal(store.get('a').sessionId,'sdk-a');assert.equal(store.get('b').agents.length,0);
 const copy=store.get('a');copy.agents[0].status='error';assert.equal(store.get('a').agents[0].status,'completed');
 store.interruptAll();assert.equal(store.get('a').status,'interrupted');
 store.sdkEvent('a',{type:'tool.execution_start',data:{toolName:'late'}});
 assert.equal(store.get('a').status,'interrupted');assert.ok(changed>=7);
});
test('tool events do not invent a working subagent',()=>{
 const store=new AgentActivityStore();store.start('a','A');
 store.sdkEvent('a',{type:'tool.execution_start',data:{toolName:'mcp-sdd-get_spec_context'}});
 assert.equal(store.get('a').status,'running');assert.equal(store.get('a').agents.length,0);
});
