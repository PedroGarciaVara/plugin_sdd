import { expect, test } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("revisa borrador: pregunta, duda, recarga y aprobación funcional", async ({ page }) => {
  const workspaceRoot = await mkdtemp(join(tmpdir(), "sdd-draft-review-"));
  let cleanup: {projectId:string;draftId?:string} | undefined;
  try {
    const response = await page.request.post("/api/projects", {
      data: { name: "Draft review E2E", workspaceRoot, mode: "new" },
    });
    expect(response.ok(), await response.text()).toBe(true);
    const body = await response.json() as { project?: { id: string }; id?: string };
    const projectId = body.project?.id ?? body.id!;
    cleanup = {projectId};
    const created = await page.request.post(`/api/projects/${projectId}/increments`, {
      data: { title: "Exportar informe", text: "Permitir exportar informes de ventas con formato CSV.", criteria: "CUANDO se exporta EL SISTEMA deberá descargar un CSV." },
    });
    expect(created.status()).toBe(200);
    cleanup.draftId = (await created.json()).increment.id;
    await page.goto("/");
    await page.getByLabel("Proyecto activo").selectOption(projectId);
    await page.getByRole("button",{name:"Flujo SDD",exact:true}).click();
    await expect(page.getByText("Exportar informe", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Revisar borrador" }).click();
    const review = page.getByRole("region", { name: "Revisión del borrador" });
    await expect(review.getByText(/¿Quién utilizará/)).toBeVisible();
    await review.getByLabel("Respuesta o duda").fill("¿Se necesitan columnas concretas?");
    await review.getByRole("button", { name: "Consultar duda" }).click();
    await expect(review.getByText("Describe el resultado visible para la persona usuaria.")).toBeVisible();
    await page.reload();
    await page.getByLabel("Proyecto activo").selectOption(projectId);
    await page.getByRole("button",{name:"Flujo SDD",exact:true}).click();
    await expect(page.getByRole("region", { name: "Revisión del borrador" })).toBeVisible();
    const reloaded = page.getByRole("region", { name: "Revisión del borrador" });
    await expect(reloaded.getByLabel("Respuesta o duda")).toBeVisible();
    await reloaded.getByLabel("Respuesta o duda").fill("Lo usarán analistas y columnas fecha, región y ventas.");
    await reloaded.getByRole("button", { name: "Responder" }).click();
    await expect(reloaded.getByText(/¿Qué resultado debe poder comprobar/)).toBeVisible();
    await reloaded.getByLabel("Respuesta o duda").fill("Descargar el CSV con los datos.");
    await reloaded.getByRole("button",{name:"Responder"}).click();
    await expect(reloaded.getByRole("button", { name: "Validar cobertura funcional" })).toBeVisible();
    await reloaded.getByRole("button", { name: "Validar cobertura funcional" }).click();
    await expect(reloaded.getByText("Cobertura funcional validada.")).toBeVisible();
    await reloaded.getByRole("button",{name:"Iniciar revisión técnica"}).click();
    await expect(reloaded.getByText("Revisión técnica completada.")).toBeVisible();
  } finally {
    if (cleanup) {
      const projectUrl = `/api/projects/${cleanup.projectId}`;
      if (cleanup.draftId) {
        const list = await page.request.get(`${projectUrl}/increments`);
        const draft = (await list.json()).increments.find((item: { id:string }) => item.id === cleanup!.draftId);
        if (draft?.status === "draft") {
          const dismissed = await page.request.post(`${projectUrl}/increments/${draft.id}/dismiss`,{data:{revision:draft.revision}});
          expect(dismissed.ok()).toBe(true);
        }
      }
      const archived = await page.request.delete(projectUrl,{data:{confirmName:"Draft review E2E"}});
      expect(archived.ok()).toBe(true);
    }

    await rm(workspaceRoot, { recursive: true, force: true });
  }
});
