import { expect, test } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("la API reanuda una revisión por proyecto, versión y pregunta", async ({request}) => {
  const workspaceRoot = await mkdtemp(join(tmpdir(),"sdd-review-api-"));
  let cleanup: {projectId:string;draftId?:string} | undefined;
  try {
    const created = await request.post("/api/projects",{data:{name:"Revisión API",workspaceRoot,mode:"new"}});
    expect(created.ok()).toBe(true);
    const project = (await created.json()).project;
    cleanup = {projectId:project.id};
    const base = `/api/projects/${project.id}/increments`;
    const draftResponse = await request.post(base,{data:{title:"Exportar informe",text:"Exportar ventas como CSV."}});
    expect(draftResponse.ok()).toBe(true);
    const draft = (await draftResponse.json()).increment;
    cleanup.draftId = draft.id;
    const review = "/api/requirements/review";
    const started = await request.post(review,{data:{projectId:project.id,draftId:draft.id,draftVersion:draft.revision}});
    expect(started.ok()).toBe(true);
    const first = await started.json();
    const reopened = await request.post(review,{data:{projectId:project.id,draftId:draft.id,draftVersion:draft.revision}});
    expect((await reopened.json()).threadId).toBe(first.threadId);
    const thread = `${review}/${first.threadId}`;
    const send = (action:string,questionId?:string,text?:string) =>
      request.post(`${thread}/resume`,{data:{projectId:project.id,action,questionId,text}});
    expect((await request.get(`${thread}?projectId=unrelated`)).status()).toBe(404);
    const clarified = await send("doubt",first.interrupt.id,"¿Qué alcance tiene?");
    expect(clarified.ok()).toBe(true);
    expect((await clarified.json()).interrupt.clarification).toBeTruthy();
    const recovered = await request.get(`${thread}?projectId=${project.id}`);
    expect((await recovered.json()).interrupt.id).toBe(first.interrupt.id);
    const answered = await send("answer",first.interrupt.id,"Analistas.");
    const second = await answered.json();
    expect(second.state.qa_history[0].had_doubt).toBe(true);
    expect((await send("answer",first.interrupt.id,"Duplicada.")).status()).toBe(409);
    expect((await send("answer",second.interrupt.id,"Descargar el CSV.")).ok()).toBe(true);
    const approved = await send("approve_functional");
    expect((await approved.json()).state.functional_approved).toBe(true);
    const technical = await send("begin_technical");
    const reviewed = await technical.json();
    expect(reviewed.state.cycle).toBe("technical");
    expect(reviewed.state.spec_ready).toBe(true);
    expect((await request.put(`${base}/${draft.id}`,{data:{
      revision:draft.revision,title:draft.title,text:"Alcance cambiado",criteria:"",
    }})).ok()).toBe(true);
    expect((await request.get(`${thread}?projectId=${project.id}`)).status()).toBe(409);
  } finally {
    if (cleanup) {
      const projectUrl = `/api/projects/${cleanup.projectId}`;
      if (cleanup.draftId) {
        const list = await request.get(`${projectUrl}/increments`);
        const draft = (await list.json()).increments.find((item: { id:string }) => item.id === cleanup!.draftId);
        if (draft?.status === "draft") {
          const dismissed = await request.post(`${projectUrl}/increments/${draft.id}/dismiss`,{data:{revision:draft.revision}});
          expect(dismissed.ok()).toBe(true);
        }
      }
      const archived = await request.delete(projectUrl,{data:{confirmName:"Revisión API"}});
      expect(archived.ok()).toBe(true);
    }
 await rm(workspaceRoot,{recursive:true,force:true}); }
});

test("el disparador exige autenticación e hilo existente", async ({request}) => {
  const url = "/api/workflow-events/resume";
  const data = {eventId:"fixture-1",projectId:"unlinked",threadId:"unknown"};
  expect((await request.post(url,{data})).status()).toBe(401);
  expect((await request.post(url,{data,headers:{authorization:"Bearer wrong"}})).status()).toBe(401);
  expect((await request.post(url,{data,headers:{authorization:"Bearer isolated-playwright-resume-fixture"}})).status()).toBe(404);
});
