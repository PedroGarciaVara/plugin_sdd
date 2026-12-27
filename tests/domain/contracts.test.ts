import assert from "node:assert/strict";
import test from "node:test";
import { isSafeProjectName, validateRequirementText } from "../../SDD_v4/packages/domain/src/index.ts";

test("project names reject paths and accept display names", () => {
  assert.equal(isSafeProjectName("../escape"), false);
  assert.equal(isSafeProjectName("SDD Proyecto 4"), true);
});

test("requirement validation accepts a brief draft and records enrichment warnings", () => {
  const invalid = validateRequirementText("pantalla");
  assert.equal(invalid.valid, false);
  const valid = validateRequirementText(
    "CREAR CALCULADORA CIENTIFICA"
  );
  assert.deepEqual(valid.errors, []);
  assert.equal(valid.warnings.length, 3);
  assert.equal(valid.valid, true);
});
