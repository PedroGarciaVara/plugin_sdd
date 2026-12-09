// Explicit live Copilot review: source reads + one fixed test runner, no MCP writes or shell tools.
const path = require('node:path');
const fs = require('node:fs');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { CopilotClient, defineTool } = require('@github/copilot-sdk');
const { environmentForAgentRuntime } = require('../dist/runtime/sddSessionConfig');
const { decideSddPermission } = require('../dist/runtime/permissionPolicy');
const { bundledCopilotConnection } = require('../dist/runtime/bundledCopilotRuntime');
const root = path.resolve(__dirname,'..');
const files=['tests/sddCanvasHost.test.js','tests/sddCanvasUi.test.js','tests/sddRequirementsView.test.js','tests/requirementsMcpClient.test.js'];
const events=[];let observed;
const tool=defineTool('validate_sdd_canvas',{
 description:'Run the fixed local SDD canvas regression suite. No input, no shell or arbitrary commands.',
 parameters:{type:'object',properties:{},additionalProperties:false},skipPermission:true,defer:'never',
 handler:async()=>{
  try {const result=await promisify(execFile)(process.execPath,['--test',...files],{cwd:root,timeout:60000,maxBuffer:128000});observed={ok:true,summary:result.stdout.slice(-2500)};}
  catch(error){observed={ok:false,summary:String(error.stdout||error.code).slice(0,6000)+'\n'+String(error.stdout||'').slice(-1000)};}
  return observed;
 }
});
async function main(){
 const client=new CopilotClient({mode:'copilot-cli',workingDirectory:root,connection:bundledCopilotConnection(root),env:environmentForAgentRuntime(process.env)});
 let session;
 try{
  await client.start();
  session=await client.createSession({workingDirectory:root,availableTools:['task','view','glob','grep','validate_sdd_canvas'],tools:[tool],
   customAgents:[{name:'canvas-reviewer',description:'Review the SDD webview and run its fixed regression validator.',prompt:'Review src/ui/requirementsCanvas.ts and src/ui/sddRequirementsView.ts. Run validate_sdd_canvas exactly once. Check stale-response handling, CSP, scope restoration, keyboard UX. Report actionable defects only; never modify files.',tools:['view','glob','grep','validate_sdd_canvas']}],
   onPermissionRequest:async request=>(request.kind==='read'?decideSddPermission(request,[root]):{kind:'reject'})});
  session.on(event=>{if(event.type.startsWith('subagent.')||event.type.startsWith('tool.execution_'))events.push({type:event.type,agent:event.data.agentName,agentId:event.agentId,tool:event.data.toolName,callId:event.data.toolCallId,success:event.data.success});});
  const response=await session.sendAndWait({prompt:'Delegate to canvas-reviewer using task. Review the SDD canvas source and run validate_sdd_canvas. Report the actual test result and any concrete bug you find, in Spanish. No edits or MCP writes.'},240000);
  const result={status:observed?.ok?'passed':'failed',sessionId:session.sessionId,validator:observed,response:response?.data.content,events};
  fs.writeFileSync(path.join(root,'test-results/sdd-canvas-copilot-review.json'),JSON.stringify(result,null,2));
  console.log(JSON.stringify({status:result.status,sessionId:result.sessionId,response:result.response}));
  if(!observed?.ok||!events.some(e=>e.type==='subagent.started'&&e.agent==='canvas-reviewer'))throw new Error('Missing successful validator or delegated agent evidence');
 }finally{await session?.disconnect().catch(()=>{});await client.stop().catch(()=>{});}
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
