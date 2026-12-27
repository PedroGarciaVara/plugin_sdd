import assert from "node:assert/strict";
import test from "node:test";
import { buildDocumentationPrompt } from "../../SDD_v4/flujo_SDD/etapas/create_documentation/index.js";

test("documentation prompt follows the supplied requirement and approved artifacts", () => {
  const prompt = buildDocumentationPrompt({
    requirementText: "Añadir exportación CSV para informes.",
    specMarkdown: "La persona puede descargar un CSV.",
    taskPlanMarkdown: "1. Añadir la acción de exportación.",
  });
  assert.match(prompt, /exportación CSV/);
  assert.match(prompt, /descargar un CSV/);
  assert.match(prompt, /acción de exportación/);
  assert.doesNotMatch(prompt, /calculadora científica/);
});
