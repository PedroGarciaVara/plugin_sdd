const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { chromium } = require('@playwright/test');
const original=Module._load;
Module._load=function(name,...args){if(name==='vscode')return {};return original.call(this,name,...args)};
const { agentSessionsHtml } = require('../dist/ui/agentSessionsView');
Module._load=original;
test('sessions show only observed agents, active progress and blocked result safely',async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage();
  const html=agentSessionsHtml(),nonce=/<script nonce="([^"]+)"/.exec(html)[1];
  const bridge=`<script nonce="${nonce}">window.acquireVsCodeApi=()=>({postMessage:m=>window.ready=m});</script>`;
  await page.setContent(html.replace('<script nonce=',bridge+'<script nonce='));
  const send=rows=>page.evaluate(rows=>window.dispatchEvent(new MessageEvent('message',{data:{type:'sessions',rows}})),rows);
  await send([]);assert.match(await page.locator('main').textContent(),/Todavía no hay encargos/);
  const row={id:'a',title:'Specs · project',status:'preparing',updatedAt:new Date().toISOString(),message:'Comprobando runtime',events:[],agents:[]};
  await send([row]);assert.match(await page.locator('#summary').textContent(),/1 sesiones activas/);
  assert.match(await page.locator('main').textContent(),/Sin subagentes iniciados/);
  row.status='running';row.sessionId='sdk-123';row.agents=[{name:'sdd-requirements',status:'running'}];
  await send([row]);assert.match(await page.locator('main').textContent(),/sdd-requirements · Trabajando/);
  row.status='blocked';row.message='<img src=x onerror="window.pwned=true">';row.agents[0].status='error';
  await send([row]);assert.match(await page.locator('main').textContent(),/Bloqueado/);
  assert.match(await page.locator('#summary').textContent(),/0 sesiones activas/);
  assert.equal(await page.locator('main img').count(),0);assert.equal(await page.evaluate(()=>window.pwned),undefined);
 }finally{await browser.close()}
});
