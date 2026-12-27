import { expect, test } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

type Increment = {
  id: string;
  projectId: string;
  parentId: string | null;
  source: "manual" | "implementation" | "testing";
  title: string;
  text: string;
  criteria: string;
  revision: number;
  status: "draft" | "published" | "dismissed";
  requirementId: string | null;
  updatedAt: string;
};

type Project = {
  id: string;
  name: string;
  workspaceRoot: string;
};

type CredentialSummary = {
  id: string;
  system: string;
  kind: "password" | "apiKey";
  url: string;
  updatedAt: string;
};

function projectFromResponse(body: unknown): Project {
  if (typeof body !== "object" || body === null) {
    throw new Error("La respuesta de proyecto no es un objeto.");
  }
  const envelope = body as { project?: Project };
  return envelope.project ?? (body as Project);
}

test.describe.serial("z-factory increment and credential API contracts", () => {
  let suiteRoot = "";

  test.beforeAll(async () => {
    suiteRoot = await mkdtemp(join(tmpdir(), "sdd-v4-z-factory-"));
  });

  test.afterAll(async () => {
    await rm(suiteRoot, { recursive: true, force: true });
  });

  test("increments support optimistic updates, parent links, publication and history", async ({ page }) => {
    const workspaceRoot = await mkdtemp(join(suiteRoot, "project-"));
    const createProject = await page.request.post("/api/projects", {
      data: {
        name: "Fábrica E2E",
        workspaceRoot,
        mode: "new",
      },
    });
    expect([200, 201]).toContain(createProject.status());
    const project = projectFromResponse(await createProject.json());
    expect(project.id).toMatch(/^project-/);

    const base = `/api/projects/${encodeURIComponent(project.id)}/increments`;
    const initialList = await page.request.get(base);
    expect(initialList.status()).toBe(200);
    const initialBody = await initialList.json() as { increments: Increment[] };
    expect(Array.isArray(initialBody.increments)).toBe(true);

    const createParent = await page.request.post(base, {
      data: {
        parentId: null,
        title: "Incremento padre",
        text: "Texto ficticio del incremento padre.",
        criteria: "CUANDO se publica, EL SISTEMA deberá crear un requerimiento borrador.",
      },
    });
    expect(createParent.status()).toBe(200);
    const parentBody = await createParent.json() as { increment: Increment };
    const parent = parentBody.increment;
    expect(parent.projectId).toBe(project.id);
    expect(parent.parentId).toBeNull();
    expect(parent.source).toBe("manual");
    expect(parent.status).toBe("draft");
    expect(parent.revision).toBe(1);
    expect(parent.requirementId).toBeNull();
    expect(parent.updatedAt).not.toBe("");

    const staleUpdate = await page.request.put(`${base}/${encodeURIComponent(parent.id)}`, {
      data: {
        revision: parent.revision - 1,
        title: "Versión obsoleta",
        text: "No debe aplicarse.",
        criteria: "No debe aplicarse.",
      },
    });
    expect(staleUpdate.status()).toBe(409);

    const updateParent = await page.request.put(`${base}/${encodeURIComponent(parent.id)}`, {
      data: {
        revision: parent.revision,
        title: "Incremento padre actualizado",
        text: "Texto actualizado del incremento padre.",
        criteria: "CUANDO se actualiza, EL SISTEMA deberá conservar el número de revisión.",
      },
    });
    expect(updateParent.status()).toBe(200);
    const updatedParent = (await updateParent.json() as { increment: Increment }).increment;
    expect(updatedParent.revision).toBe(parent.revision + 1);
    expect(updatedParent.title).toBe("Incremento padre actualizado");

    const stalePublish = await page.request.post(
      `${base}/${encodeURIComponent(updatedParent.id)}/publish`,
      { data: { revision: updatedParent.revision - 1 } },
    );
    expect(stalePublish.status()).toBe(409);

    const publishedParent = await page.request.post(`${base}/${updatedParent.id}/publish`, {
      data: {revision:updatedParent.revision},
    });
    expect(publishedParent.status()).toBe(200);
    const origin = (await publishedParent.json()).increment.requirementId;
    expect(origin).toMatch(/^req-/);
    const createChild = await page.request.post(base, {
      data: {
        parentId: origin,
        title: "Incremento hijo",
        text: "Vinculado al incremento padre.",
        criteria: "CUANDO se publica el hijo, EL SISTEMA deberá enlazarlo al padre.",
      },
    });
    expect(createChild.status()).toBe(200);
    const child = (await createChild.json() as { increment: Increment }).increment;
    expect(child.parentId).toBe(origin);

    const analysis = await page.request.post(`${base}/${child.id}/analyze-scope`, {
      data: { revision: child.revision },
    });
    expect(analysis.status()).toBe(200);
    expect(await analysis.json()).toMatchObject({
      analysis: { classification: "extend_existing", compatibility: "compatible", targetRequirementId: origin },
    });

    const publishChild = await page.request.post(
      `${base}/${encodeURIComponent(child.id)}/publish`,
      { data: { revision: child.revision } },
    );
    expect(publishChild.status()).toBe(200);
    const publishedChild = (await publishChild.json() as { increment: Increment }).increment;
    expect(publishedChild.status).toBe("published");
    expect(publishedChild.parentId).toBe(origin);
    expect(publishedChild.requirementId).toMatch(/^req-/);

    const requirementResponse = await page.request.get(
      `/api/requirements/${encodeURIComponent(publishedChild.requirementId ?? "")}`,
    );
    expect(requirementResponse.status()).toBe(200);
    const requirementBody = await requirementResponse.json() as {
      requirement?: { id: string; projectId: string; status: string };
    };
    expect(requirementBody.requirement?.id).toBe(publishedChild.requirementId);
    expect(requirementBody.requirement?.projectId).toBe(project.id);
    expect(requirementBody.requirement?.status).toBe("draft");
    expect(requirementBody.requirement).toMatchObject({parentId:origin,incrementId:child.id});
    const unlinked = await page.request.post(base, {
      data: { parentId: null, title: "Pendiente", text: "Una propuesta sin origen explícito.", criteria: "Revisar el alcance." },
    });
    expect(unlinked.status()).toBe(200);
    const extra = (await unlinked.json()).increment;
    const uncertain = await page.request.post(`${base}/${extra.id}/publish`, {
      data: { revision: extra.revision },
    });
    expect(uncertain.status()).toBe(409);
    expect(await uncertain.json()).toMatchObject({ analysis: { compatibility: "uncertain" } });

    const dismissParent = await page.request.post(
      `${base}/${encodeURIComponent(extra.id)}/dismiss`,
      { data: { revision: extra.revision } },
    );
    expect(dismissParent.status()).toBe(200);
    const dismissedParent = (await dismissParent.json() as { increment: Increment }).increment;
    expect(dismissedParent.status).toBe("dismissed");

    const list = await page.request.get(base);
    expect(list.status()).toBe(200);
    const listBody = await list.json() as { increments: Increment[] };
    expect(listBody.increments.map((item) => item.id)).toEqual(
      expect.arrayContaining([updatedParent.id, publishedChild.id]),
    );

    const parentHistory = await page.request.get(
      `${base}/${encodeURIComponent(updatedParent.id)}/history`,
    );
    expect(parentHistory.status()).toBe(200);
    const parentHistoryBody = await parentHistory.json() as { history: Increment[] };
    expect(Array.isArray(parentHistoryBody.history)).toBe(true);
    expect(parentHistoryBody.history.length).toBeGreaterThanOrEqual(2);
    expect(parentHistoryBody.history.some((item) => item.revision === 1)).toBe(true);
    expect(parentHistoryBody.history.some((item) => item.status === "draft")).toBe(true);

    const childHistory = await page.request.get(
      `${base}/${encodeURIComponent(publishedChild.id)}/history`,
    );
    expect(childHistory.status()).toBe(200);
    const childHistoryBody = await childHistory.json() as { history: Increment[] };
    expect(childHistoryBody.history.some((item) => item.status === "published")).toBe(true);
  });

  test("credentials can be created, replaced, checked safely and deleted", async ({ page }) => {
    const initial = await page.request.get("/api/credentials");
    expect(initial.status()).toBe(200);
    const initialBody = await initial.json() as { credentials: CredentialSummary[] };
    expect(Array.isArray(initialBody.credentials)).toBe(true);

    const secret = "FAKE-SYSTEM-SECRET-DO-NOT-USE";
    const created = await page.request.post("/api/credentials", {
      data: {
        system: "Sistema E2E ficticio",
        kind: "password",
        url: "https://example.com/check",
        username: "fake-user",
        secret,
      },
    });
    expect([200, 201]).toContain(created.status());
    const createdText = await created.text();
    expect(createdText).not.toContain(secret);
    const createdBody = JSON.parse(createdText) as { credential: CredentialSummary };
    const credential = createdBody.credential;
    expect(credential.id).not.toBe("");
    expect(credential.system).toBe("Sistema E2E ficticio");
    expect(credential.kind).toBe("password");
    expect(credential.url).toBe("https://example.com/check");

    const wrongCheck = await page.request.post(
      `/api/credentials/${encodeURIComponent(credential.id)}/check`,
      { data: { confirmUrl: "https://wrong.example.invalid/check" } },
    );
    expect(wrongCheck.status()).toBe(409);

    const replacementSecret = "FAKE-REPLACEMENT-SECRET-DO-NOT-USE";
    const replaced = await page.request.post("/api/credentials", {
      data: {
        id: credential.id,
        system: "Sistema E2E reemplazado",
        kind: "apiKey",
        url: "https://example.com/check",
        secret: replacementSecret,
      },
    });
    expect([200, 201]).toContain(replaced.status());
    const replacedText = await replaced.text();
    expect(replacedText).not.toContain(replacementSecret);
    expect(replacedText).not.toContain(secret);
    const replacedCredential = (JSON.parse(replacedText) as { credential: CredentialSummary }).credential;
    expect(replacedCredential.id).toBe(credential.id);
    expect(replacedCredential.system).toBe("Sistema E2E reemplazado");
    expect(replacedCredential.kind).toBe("apiKey");

    const wrongDelete = await page.request.delete(
      `/api/credentials/${encodeURIComponent(credential.id)}`,
      { data: { confirmName: "Nombre incorrecto" } },
    );
    expect(wrongDelete.status()).toBe(409);

    const deleted = await page.request.delete(
      `/api/credentials/${encodeURIComponent(credential.id)}`,
      { data: { confirmName: "Sistema E2E reemplazado" } },
    );
    expect(deleted.status()).toBe(200);

    const finalList = await page.request.get("/api/credentials");
    expect(finalList.status()).toBe(200);
    const finalBody = await finalList.json() as { credentials: CredentialSummary[] };
    expect(finalBody.credentials.some((item) => item.id === credential.id)).toBe(false);
  });
});

test("el navegador guarda credenciales sin revelar sus valores y publica borradores", async ({page}) => {
  const root = await mkdtemp(join(tmpdir(),"factory-ui-"));
  test.info().annotations.push({type:"project",description:"Borradores UI"});
  const created = await page.request.post("/api/projects",{data:{name:"Borradores UI",mode:"new",workspaceRoot:root}});
  const projectId = (await created.json()).project.id;
  await page.goto("/");
  await page.getByRole("button",{name:"Runtime / Credenciales"}).click();
  await page.getByRole("button",{name:"Nueva credencial"}).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Sistema",{exact:true}).fill("Demo API");
  await dialog.getByLabel("Tipo de credencial").selectOption("apiKey");
  await dialog.getByLabel("URL HTTPS").fill("https://example.org/status");
  await dialog.getByLabel("Secreto nuevo").fill("sample-fake-token");
  await dialog.getByRole("button",{name:"Guardar"}).click();
  await expect(page.locator(".sc-row").filter({hasText:"Demo API"})).toBeVisible();
  await page.getByRole("button",{name:"Eliminar",exact:true}).click();
  await dialog.getByLabel("Confirmación").fill("Demo API");
  await dialog.getByRole("button",{name:"Eliminar",exact:true}).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button",{name:"Flujo SDD",exact:true}).click();
  await page.getByLabel("Proyecto activo").selectOption(projectId);
  const panel = page.locator(".increment-panel");
  await panel.getByText("Añadir desde cero").click();
  await panel.getByLabel("Título",{exact:true}).fill("Suma con decimales");
  await panel.getByText("Crear borrador",{exact:true}).click();
  const row = panel.locator("article").filter({hasText:"Suma con decimales"});
  await row.getByText("Enriquecer con IA").click();
  await expect(row.getByLabel("Criterios",{exact:true})).not.toHaveValue("");
  await row.getByText("Cerrar",{exact:true}).click();
  await row.getByText("Editar",{exact:true}).click();
  await expect(row.getByLabel("Criterios",{exact:true})).toHaveValue("");
  await row.getByLabel("Texto",{exact:true}).fill("Permitir sumas de números decimales.");
  await row.getByLabel("Criterios",{exact:true}).fill("La suma 0,1 + 0,2 devuelve 0,3.");
  await row.getByText("Guardar revisión").click();
  await row.getByText("Publicar como nuevo requisito").click();
  await expect(page.locator(".detail h2")).toHaveText("Suma con decimales");
  await rm(root,{recursive:true,force:true});
});
