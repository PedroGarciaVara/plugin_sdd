import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { analyzeRequirementScope } from "../../SDD_v4/flujo_SDD/etapas/review_scope/analyze-requirement-scope.js";
import type { Increment } from "../../SDD_v4/flujo_SDD/adapters/increment-store.js";
import type { Requirement } from "@sdd-v4/domain";

const draft: Increment = {
  id: "draft-1", projectId: "project-1", parentId: "req-1", source: "manual",
  title: "Exportar informes", text: "Permitir exportación CSV", criteria: "El usuario descarga un CSV",
  revision: 2, status: "draft", requirementId: null, updatedAt: new Date().toISOString(),
};
const requirement: Requirement = {
  id: "req-1", projectId: "project-1", title: "Informes", text: "Mostrar informes", status: "completed",
  stage: "terminal", validatedAt: null, createdAt: "", updatedAt: "", worktreePath: null, branch: null,
  attempt: 1, summary: "", checks: [], specMarkdown: "", taskPlanMarkdown: "", diff: "",
  mcpTrace: { projectId: "mcp-project", changeId: "change-1", requirementId: "mcp-req-1", specificationId: null,
    taskPlanId: null, requirementStatus: "completed", requirementApprovalEventId: null, specificationStatus: null, taskPlanStatus: null },
};

async function analyzeWith(response: unknown) {
  const directory = await mkdtemp(join(tmpdir(), "sdd-scope-test-"));
  const agents = { launch: async (input: { workingDirectory: string }) => {
    await mkdir(input.workingDirectory, { recursive: true });
    await writeFile(join(input.workingDirectory, "scope-analysis.json"), JSON.stringify(response));
    return {} as never;
  } };
  try { return await analyzeRequirementScope(agents, draft, [requirement]); }
  finally { await rm(directory, { recursive: true, force: true }); }
}

test("valida una relación de ampliación compatible con un requisito existente", async () => {
  const result = await analyzeWith({
    classification: "extend_existing", compatibility: "compatible", targetRequirementId: "req-1",
    summary: "Añade una forma de exportar los informes existentes.",
    relations: [{ requirementId: "req-1", relation: "extends", explanation: "Añade una salida al mismo objetivo." }], questions: [],
  });
  assert.equal(result.classification, "extend_existing");
  assert.equal(result.targetRequirementId, "req-1");
});

test("no acepta el conflicto si la compatibilidad no queda marcada como conflicto", async () => {
  await assert.rejects(() => analyzeWith({
    classification: "conflict", compatibility: "compatible", targetRequirementId: "req-1",
    summary: "Reglas opuestas.", relations: [], questions: [],
  }), /sin marcar compatibilidad conflictiva/);
});

test("rechaza referencias a requisitos ajenos al proyecto analizado", async () => {
  await assert.rejects(() => analyzeWith({
    classification: "new_requirement", compatibility: "compatible", targetRequirementId: "req-other",
    summary: "Nueva capacidad.", relations: [], questions: [],
  }), /fuera del contrato/);
});
