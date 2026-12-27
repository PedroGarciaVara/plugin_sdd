import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { inferSkillNeeds } from "../../SDD_v4/packages/domain/src/skill-intent.ts";

const casesPath = new URL("../skill-registry/fixtures/casos.jsonl", import.meta.url);
const rows = (await readFile(fileURLToPath(casesPath), "utf8"))
  .trim()
  .split(/\r?\n/)
  .map((line) => JSON.parse(line))
  .filter((row) => row.id.startsWith("C"));
const capabilityDomains: Record<string, string> = {
  "api.page": "backend",
  "api.page.test": "backend",
  "api.cursor": "backend",
  "api.offset": "backend",
  "dax.ytd": "powerbi",
  "dialog.criteria": "frontend",
  "delta.plan": "databricks",
  "delta.merge": "databricks",
  "ui.page": "frontend",
  "api.validate": "backend",
  "api.errors": "backend",
  "web.calculator.requirement": "frontend",
  "web.calculator.plan": "frontend",
  "web.calculator.implementation": "frontend",
  "web.calculator.testing": "frontend",
  "web.calculator.documentation": "frontend",
};
test("infers conservative skills across the 14 reference cases", () => {
  assert.equal(rows.length, 14);
  for (const row of rows) {
    const got = inferSkillNeeds(row.phase, row.goal)
      .map((x) => `${x.domain}:${x.capability}`)
      .sort();
    const expected = row.needs
      .map((capability: string) => `${capabilityDomains[capability]}:${capability}`)
      .sort();
    assert.deepEqual(got, expected, row.id);
    for (const need of inferSkillNeeds(row.phase, row.goal))
      assert.equal(need.domain, capabilityDomains[need.capability], row.id);
  }
});

test("nearby wording, explicit negation and unrelated technology stay empty", () => {
  for (const goal of [
    "Crear una API de ventas",
    "No calcular acumulado anual DAX",
    "Implementar un endpoint sin paginación",
    "Corregir título sin tocar el acumulado DAX",
    "No paginar la API",
    "Do not paginate the API",
    "Corregir título de una API con paginación",
    "Review the sales file name",
    "Mention Power BI while fixing a typo",
  ]) {
    assert.deepEqual(inferSkillNeeds("execution", goal), [], goal);
  }
});

test("the scientific web calculator selects one registry skill for each workflow phase", () => {
  const cases = [
    ["requirements", "Especificar calculadora científica web"],
    ["planning", "Planificar calculadora científica web"],
    ["execution", "Implementar calculadora científica web en JavaScript"],
    ["testing", "Probar calculadora científica web en JavaScript"],
    ["documentation", "Documentar calculadora científica web en JavaScript"],
  ] as const;
  const needs = cases.map(([phase, goal]) => inferSkillNeeds(phase, goal));
  assert.deepEqual(needs.map(items => items.length), [1, 1, 1, 1, 1]);
  assert.deepEqual(needs.map(items => items[0]?.capability), [
    "web.calculator.requirement", "web.calculator.plan", "web.calculator.implementation",
    "web.calculator.testing", "web.calculator.documentation",
  ]);
});
