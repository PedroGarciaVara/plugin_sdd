const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('@playwright/test');
const { requirementsHtml } = require('../dist/ui/requirementsCanvas');
let browser;
test.before(async () => { browser = await chromium.launch({ headless:true }); });
test.after(async () => { await browser?.close(); });
async function pageFor(saved) {
  const page = await browser.newPage({ viewport:{width:1440,height:1000} });
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const html=requirementsHtml(), nonce=/<script nonce="([^"]+)"/.exec(html)[1];
  const bridge=`<script nonce="${nonce}">window.messages=[];window.persisted=${JSON.stringify(saved||null)};window.acquireVsCodeApi=()=>({getState:()=>window.persisted,setState:s=>window.persisted=s,postMessage:m=>window.messages.push(m)});window.deliver=m=>window.dispatchEvent(new MessageEvent('message',{data:m}));</script>`;
  await page.setContent(html.replace('<script nonce=',bridge+'<script nonce='));
  assert.deepEqual(await page.evaluate(()=>window.messages.splice(0)),[{type:'ready'}]);
  return {page,errors};
}
const scope=JSON.stringify({project_name:'Proyecto Canvas',change_id:'change-a'});
const requirement={requirement_id:'req-a',requirement_key:'REQ-01',title:'Canvas accesible y trazable',version:2};
const spec={specification_id:'spec-a',spec_key:'SPEC-01',title:'Navegación del flujo',status:'approved',current_version:3};
const tasks=[{task_id:'task-a',task_key:'TASK-01',task_plan_id:'plan-a',title:'Implementar navegación',status:'completed'}, {task_id:'task-b',task_key:'TASK-02',task_plan_id:'plan-a',title:'Validar teclado',status:'blocked'}, {task_id:'task-c',task_key:'TASK-03',task_plan_id:'plan-a',title:'Comprobar ejecución',status:'in_progress'}];
async function deliver(page,data){await page.evaluate(m=>window.deliver(m),data)}
async function load(page){
 await deliver(page,{type:'loading',scope,context:{project:'Proyecto Canvas',change_id:'change-a'}});
 await deliver(page,{type:'requirements',state:'ready',columns:['requirement_key','title','version'],rows:[requirement]});
}
async function selectSpec(page){
 await page.locator('#requirements tbody tr').press('Enter');
 assert.equal(await page.locator('#requirements tbody tr').evaluate(node=>node===document.activeElement),true);
 await deliver(page,{type:'specifications',state:'ready',columns:['spec_key','title','status'],rows:[spec]});
 await page.locator('#specifications tbody tr').press('Space');
 assert.equal(await page.locator('#specifications tbody tr').evaluate(node=>node===document.activeElement),true);
 await deliver(page,{type:'task_plans',state:'ready',columns:['plan_key','title','status'],rows:[{task_plan_id:'plan-a',plan_key:'PLAN-01',title:'Plan de implementación',status:'approved'}]});
 await deliver(page,{type:'tasks',state:'ready',columns:['task_key','title','status'],rows:tasks});
}
test('canvas scopes progress, keyboard selection, filtering, board and human review',async()=>{
 const {page,errors}=await pageFor();await load(page);await selectSpec(page);
 assert.equal(await page.locator('#count-tasks').textContent(),'3');
 assert.equal(await page.locator('#tasks-progress').textContent(),'1 completadas de 3');
 assert.equal(await page.locator('#count-blocked').textContent(),'1');
 assert.equal(await page.locator('#specifications tr.selected').count(),1);
 await page.locator('#task-view').selectOption('board');
 assert.equal(await page.locator('.task-card').count(),3);
 await page.locator('#status-filter').selectOption('blocked');
 assert.equal(await page.locator('.task-card').count(),1);
 assert.equal(await page.locator('#count-tasks').textContent(),'3');
 await page.locator('.task-card').click();
 assert.equal(await page.locator('.task-card').evaluate(node=>node===document.activeElement),true);
 const request=await page.evaluate(()=>window.messages.filter(x=>x.type==='load_detail').at(-1));
 await deliver(page,{type:'detail_loaded',request_id:request.request_id,artifact_type:'task',artifact_id:'task-b',markdown_html:'<p>Revisar teclado</p>',fields:{acceptance_checks:['Enter y espacio'],traceability:[{requirement_id:'req-a'}]}});
 await page.locator('.detail-fields summary').click();
 assert.match(await page.locator('.detail-fields').textContent(),/Enter y espacio/);
 await page.locator('#status-filter').selectOption('all');
 const saved=await page.evaluate(()=>window.persisted);
 assert.equal(saved.path.task,'task-b');assert.equal(saved.taskView,'board');
 assert.equal(JSON.stringify(saved).includes('Revisar teclado'),false);
 await page.locator('#human-review').click();
 assert.deepEqual(await page.evaluate(()=>window.messages.at(-1)),{type:'request_human_review'});
 fs.mkdirSync(path.join(__dirname,'../test-results'),{recursive:true});
 await page.screenshot({path:path.join(__dirname,'../test-results/sdd-canvas-desktop.png'),fullPage:true});
 await page.setViewportSize({width:430,height:900});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
 await page.screenshot({path:path.join(__dirname,'../test-results/sdd-canvas-mobile.png'),fullPage:true});
 assert.deepEqual(errors,[]);await page.close();
});
test('refresh restores hierarchy, ignores stale detail, and switching scope clears saved IDs',async()=>{
 const {page,errors}=await pageFor();await load(page);await selectSpec(page);
 await page.locator('#tasks tbody tr[data-id="task-b"]').click();
 await page.locator('#retry').click();
 await load(page);
 assert.equal(await page.locator('#requirements tr.selected').count(),1);
 await deliver(page,{type:'specifications',state:'ready',columns:['title'],rows:[spec]});
 assert.equal(await page.locator('#specifications tr.selected').count(),1);
 await deliver(page,{type:'tasks',state:'ready',columns:['title'],rows:tasks});
 const latest=await page.evaluate(()=>window.messages.filter(x=>x.type==='load_detail').at(-1));
 assert.equal(latest.artifact_id,'task-b');
 await deliver(page,{type:'detail_loaded',request_id:latest.request_id-1,artifact_type:'task',artifact_id:'task-b',markdown_html:'<p>OBSOLETO</p>'});
 assert.equal(await page.locator('.detail-body').textContent(),'Cargando detalle...');
 await deliver(page,{type:'loading',scope:'different',context:{project:'Otro',change_id:'change-b'}});
 await deliver(page,{type:'requirements',state:'ready',columns:['title'],rows:[requirement]});
 assert.equal(await page.locator('#requirements tr.selected').count(),0);
 assert.equal(await page.locator('#count-tasks').textContent(),'—');
 assert.equal(await page.locator('#project-context').textContent(),'Proyecto · Otro');
 assert.deepEqual(errors,[]);await page.close();
});
test('CSP and Markdown allowlist block injected code, command links, images and event attributes',async()=>{
 const {page,errors}=await pageFor();await load(page);await selectSpec(page);
 await page.locator('#tasks tbody tr').first().click();
 const request=await page.evaluate(()=>window.messages.filter(x=>x.type==='load_detail').at(-1));
 await deliver(page,{type:'detail_loaded',request_id:request.request_id,artifact_type:'task',artifact_id:'task-a',markdown_html:'<img src="https://example.com/leak" onerror="window.xss=true"><p onclick="window.xss=true">Seguro</p><a href="command:workbench.action.closeWindow">No ejecutar</a><script>window.xss=true</script>'});
 assert.equal(await page.locator('.detail-body img,.detail-body script,.detail-body [onclick],.detail-body a[href]').count(),0);
 await page.evaluate(()=>{const s=document.createElement('script');s.textContent='window.xss=true';document.body.append(s)});
 assert.equal(await page.evaluate(()=>window.xss),undefined);
 await deliver(page,{type:'task_plans',state:'error',columns:[],rows:[],message:'Fallo de lectura'});
 await deliver(page,{type:'tasks',state:'ready',columns:['title'],rows:tasks});
 assert.equal(await page.locator('#status-task-plans').textContent(),'Fallo de lectura');
 assert.deepEqual(errors,[]);await page.close();
});

test('setup state explains missing project, opens chat and recovers to real data',async()=>{
 const {page,errors}=await pageFor();
 await deliver(page,{type:'loading',scope:'empty',context:{project:'Proyecto nuevo'}});
 await deliver(page,{type:'setup_required',project_name:'Proyecto nuevo',message:'Este proyecto todavía no está registrado en MCP-SDD.'});
 assert.equal(await page.locator('#setup').isVisible(),true);
 assert.equal(await page.locator('#human-review').isDisabled(),true);
 assert.match(await page.locator('#setup-prompt').textContent(),/@sdd.*Proyecto nuevo/);
 await page.locator('#open-sdd-chat').click();
 assert.deepEqual(await page.evaluate(()=>window.messages.at(-1)),{type:'open_sdd_chat'});
 await page.locator('#retry').click();
 assert.deepEqual(await page.evaluate(()=>window.messages.at(-1)),{type:'retry'});
 assert.equal(await page.evaluate(()=>window.messages.some(m=>m.type==='load_detail')),false);
 await load(page);
 assert.equal(await page.locator('#setup').isVisible(),false);
 assert.equal(await page.locator('#human-review').isDisabled(),false);
 assert.equal(await page.locator('#requirements tbody tr').count(),1);
 assert.deepEqual(errors,[]);await page.close();
});


test('requirement validation status and row action follow current approval', async () => {
 const {page,errors}=await pageFor();
 await deliver(page,{type:'loading',scope,context:{project:'Proyecto Canvas',change_id:'change-a'}});
 const columns=['requirement_key','title','version','validation_status','validation_action'];
 await deliver(page,{type:'requirements',state:'ready',validation_status:'pending',columns,rows:[{...requirement,validation_status:'pending'}]});
 assert.match(await page.locator('#requirements tbody').textContent(),/Pendiente de validación/);
 await page.locator('#requirements tbody tr').click();
 assert.match(await page.locator('#detail .detail-meta').textContent(),/Pendiente de validación/);
 await page.locator('#detail button').click();
 assert.deepEqual(await page.evaluate(()=>window.messages.at(-1)),{type:'request_human_review'});
 await page.evaluate(()=>window.messages=[]);
 await page.locator('#requirements tbody button').click();
 assert.deepEqual(await page.evaluate(()=>window.messages.at(-1)),{type:'request_human_review'});
 assert.equal(await page.evaluate(()=>window.messages.filter(m=>m.type==='load_detail').length),0);
 await deliver(page,{type:'requirements',state:'ready',validation_status:'approved',columns,rows:[{...requirement,validation_status:'approved'}]});
 assert.equal(await page.locator('#requirements tbody button').isDisabled(),false);
 assert.equal(await page.locator('#requirements tbody button').textContent(),'No validado');
 assert.equal(await page.locator('#human-review').isDisabled(),false);
 await deliver(page,{type:'requirements',state:'ready',validation_status:'unknown',validation_message:'Configura la conexión BD del host.',columns,rows:[{...requirement,validation_status:'unknown'}]});
 assert.match(await page.locator('#requirements tbody').textContent(),/Sin verificar/);
 assert.match(await page.locator('#message').textContent(),/Configura/);
 assert.deepEqual(errors,[]);await page.close();
});

test('approved requirements expose enabled No validado actions and pending restores validation', async () => {
 const {page,errors}=await pageFor();await load(page);
 await deliver(page,{type:'requirements',state:'ready',validation_status:'approved',columns:['title','validation_action'],rows:[{...requirement,validation_status:'approved'}]});
 const rowButton=page.locator('#requirements tbody button');
 assert.equal(await rowButton.textContent(),'No validado');assert.equal(await rowButton.isEnabled(),true);
 await rowButton.click();
 assert.deepEqual(await page.evaluate(()=>window.messages.at(-1)),{type:'request_revoke_validation'});
 await page.locator('#requirements tbody tr').click();
 await page.locator('#detail button').first().click();
 assert.deepEqual(await page.evaluate(()=>window.messages.at(-1)),{type:'request_revoke_validation'});
 await page.locator('#human-review').click();
 assert.deepEqual(await page.evaluate(()=>window.messages.at(-1)),{type:'request_revoke_validation'});
 await deliver(page,{type:'requirements',state:'ready',validation_status:'pending',columns:['title','validation_action'],rows:[{...requirement,validation_status:'pending'}]});
 await page.locator('#requirements tbody button').click();
 assert.deepEqual(await page.evaluate(()=>window.messages.at(-1)),{type:'request_human_review'});
 assert.deepEqual(errors,[]);await page.close();
});
test('spec validation starts planning and task UI exposes the six lifecycle states', async () => {
 const {page,errors}=await pageFor(); await load(page); await selectSpec(page);
 const button=page.getByRole('button',{name:'Crear o continuar plan y tareas',exact:true});
 await button.click();
 assert.deepEqual(await page.evaluate(()=>window.messages.at(-1)),{type:'validate_specification',specification_id:'spec-a',expected_version:3});
 assert.equal(await button.isDisabled(),true);
 await deliver(page,{type:'planning',active:true});
 assert.match(await page.locator('#message').textContent(),/ejecución en curso/);
 await deliver(page,{type:'planning',active:false});
 const statuses=['ready','in_progress','pending_validation','done','test_failed','rejected'];
 await deliver(page,{type:'tasks',state:'ready',columns:['task_key','title','status'],rows:statuses.map((status,i)=>({task_id:'lifecycle-'+i,task_key:'TASK-'+i,title:'Tarea '+i,status,current_version:1}))});
 assert.deepEqual(await page.locator('#tasks tbody .badge').allTextContents(),['No iniciada','En curso','Pendiente validación','Validada','test NO OK','Rechazada']);
 await page.locator('#task-view').selectOption('board');
 assert.equal(await page.locator('.board-column').count(),6);
 assert.equal(await page.locator('.task-card').count(),6);
 await page.screenshot({path:path.join(__dirname,'../test-results/sdd-planning-lifecycle-20261201.png'),fullPage:true});
 assert.deepEqual(errors,[]);await page.close();
});
test('manual pending button dispatches once and is disabled during execution',async()=>{
 const {page,errors}=await pageFor();await load(page);
 await deliver(page,{type:'requirements',state:'ready',validation_status:'approved',columns:['title'],rows:[{...requirement,validation_status:'approved'}]});
 const button=page.getByRole('button',{name:'Relanzar tareas pendientes',exact:true});
 await button.click();assert.deepEqual(await page.evaluate(()=>window.messages.at(-1)),{type:'run_pending_tasks'});
 assert.equal(await button.isDisabled(),true);
 await deliver(page,{type:'planning',active:true});assert.equal(await button.isDisabled(),true);
 await deliver(page,{type:'planning',active:false});assert.equal(await button.isDisabled(),false);
 assert.deepEqual(errors,[]);await page.close();
});


test('ending planning clears the in-progress banner and preserves later execution results',async()=>{
 const {page,errors}=await pageFor();await load(page);
 await deliver(page,{type:'planning',active:true});
 assert.equal(await page.locator('#execution-state').isVisible(),true);
 assert.match(await page.locator('#execution-state').textContent(),/en curso/);
 await deliver(page,{type:'planning',active:false});
 assert.equal(await page.locator('#execution-state').isVisible(),false);
 assert.equal(await page.locator('#execution-state').textContent(),'');
 await deliver(page,{type:'execution_result',status:'blocked',message:'Preparación de pruebas pendiente'});
 assert.equal(await page.locator('#execution-state').isVisible(),true);
 assert.equal(await page.locator('#execution-state').textContent(),'Preparación de pruebas pendiente');
 assert.deepEqual(errors,[]);await page.close();
});
