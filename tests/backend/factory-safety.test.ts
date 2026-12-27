import test from "node:test";
import assert from "node:assert/strict";
import type { AgentSession, GraphState } from "@sdd-v4/domain";
import { authHeaders, checkCredential } from "../../SDD_v4/credentials/credential-routes.js";
import { collectDiscoveries } from "../../SDD_v4/flujo_SDD/adapters/discoveries.js";
import { IncrementStore } from "../../SDD_v4/flujo_SDD/adapters/increment-store.js";
import { SqliteStore } from "../../SDD_v4/packages/backend/src/infrastructure/sqlite-store.js";

test("authentication formats and local destinations", async () => {
  const credential = {id:"id", system:"example", url:"https://127.0.0.1/test", updatedAt:"",
    kind:"password" as const, username:"u", secret:"p"};
  assert.deepEqual(authHeaders(credential), {Authorization:"Basic dTpw"});
  assert.deepEqual(authHeaders({...credential,kind:"apiKey"}), {Authorization:"Bearer p"});
  assert.deepEqual(authHeaders({...credential,kind:"xApiKey"}), {"X-API-Key":"p"});
  await assert.rejects(checkCredential(credential));
  await assert.rejects(checkCredential({...credential,url:"https://localhost/test"}));
  await assert.rejects(checkCredential({...credential,url:"https://example.com:8443/test"}));
});

test("capture scopes proposals to their run and deduplicates replay without overwriting revisions", () => {
  const store = new SqliteStore(":memory:");
  try {
    const drafts = new IncrementStore(store.database);
    const state = {projectId:"project",requirementId:"req",discoverySessions:["s1"]} as GraphState;
    const proposal = {title:"Suma decimal",text:"La suma requiere precisión decimal",criteria:"0.1+0.2=0.3"};
    const content = "SDD_DISCOVERY {!}\nSDD_DISCOVERY " + JSON.stringify(proposal);
    const session = {id:"s1",phase:"testing",status:"completed",projectId:"project",requirementId:"req",
      output:JSON.stringify({type:"assistant.message",data:{content}})} as AgentSession;
    store.saveAgentSession(session);
    collectDiscoveries(store,{...state,projectId:"other"},"testing");
    collectDiscoveries(store,state,"execution");
    assert.equal(drafts.list("other").length + drafts.list("project").length,0);
    assert.match(collectDiscoveries(store,state,"testing"),/inválido: 1/);
    const item = drafts.list("project")[0]!;
    assert.equal(item.parentId,"req");
    assert.equal(item.source,"testing");
    drafts.edit("project",item.id,1,{...proposal,title:"Revisado"});
    collectDiscoveries(store,state,"testing");
    assert.deepEqual(drafts.list("project").map(d => d.title),["Revisado"]);
  } finally {
    store.database.close();
  }
});
