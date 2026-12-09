const assert=require('node:assert/strict');
const test=require('node:test');
const Module=require('node:module');
const {RequirementsMcpClient,ProjectNotRegisteredError}=require('../dist/mcp/requirementsMcpClient');
const opened=[],errors=[];
const original=Module._load;
Module._load=function(name,...args){
 if(name==='vscode')return {TreeItem:class{},TreeItemCollapsibleState:{None:0},EventEmitter:class{event=()=>{};fire(){}},ThemeIcon:class{},workspace:{workspaceFolders:[{name:'project',uri:{fsPath:'/tmp/project'}}]},window:{showErrorMessage:message=>errors.push(message)}};
 if(name==='./sddRequirementsView')return {REQUIREMENTS_COMMAND:'sdd.requirements.open',projectLocatorForWorkspace:f=>({project_name:f.name}),SddRequirementsView:class{open(...args){opened.push(args)}}};
 return original.call(this,name,...args);
};
const {RequirementsLauncherView}=require('../dist/ui/requirementsLauncherView');
Module._load=original;
test('PROJECT_NOT_FOUND is typed without displaying untrusted backend text',async()=>{
 const client=new RequirementsMcpClient(async()=>({content:[{type:'text',text:JSON.stringify({ok:false,error_code:'PROJECT_NOT_FOUND',message:'password=synthetic-secret'})}]}));
 await assert.rejects(client.listChanges({project_name:'project'}),error=>error instanceof ProjectNotRegisteredError&&!error.message.includes('synthetic-secret'));
});
test('unregistered project opens canvas setup instead of reporting a runtime failure',async()=>{
 const before=errors.length;
 const view=new RequirementsLauncherView({createCorrelationId:()=> 'corr',listChanges:async()=>{throw new ProjectNotRegisteredError()}});
 await view.refresh();await view.select({project_name:'project'});
 assert.equal(errors.length,before);
 const [locator,,message]=opened.at(-1);assert.deepEqual(locator,{project_name:'project'});assert.match(message,/no está registrado/);
});
test('registered project without changes opens setup and never invents a change ID',async()=>{
 const view=new RequirementsLauncherView({createCorrelationId:()=> 'corr',listChanges:async()=>[]});
 await view.refresh();await view.select({project_name:'project'});
 const [locator,,message]=opened.at(-1);assert.equal(locator.change_id,undefined);assert.match(message,/todavía no tiene cambios/);
});
test('runtime failures remain errors rather than being presented as an empty project',async()=>{
 const before=opened.length;
 const view=new RequirementsLauncherView({createCorrelationId:()=> 'corr',listChanges:async()=>{throw new Error('Runtime unavailable')}});
 await view.refresh();await view.select({project_name:'project'});
 assert.equal(opened.length,before);assert.match(errors.at(-1),/Runtime unavailable/);
});
