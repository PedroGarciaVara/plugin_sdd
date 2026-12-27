import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { selectSkills, type SkillOption } from "../../SDD_v4/packages/domain/src/skill-selector.ts";

const here = new URL(".", import.meta.url);
const catalog = JSON.parse(
  await readFile(new URL("../skill-registry/fixtures/catalogo.json", here), "utf8"),
) as Array<SkillOption & { phase: string; domain: string }>;
const cases = (await readFile(new URL("../skill-registry/fixtures/casos.jsonl", here), "utf8"))
  .trim()
  .split("\n")
  .map((x) => JSON.parse(x))
  .filter((row) => row.id.startsWith("C"));

test("14 catálogo cases: minimum eligible set", () => {
  for (const c of cases) {
    const candidates = catalog.filter((x) => x.phase === c.phase && c.domains.includes(x.domain));
    const result = selectSkills({ needs: c.needs, base: c.base, budget: c.budget ?? 1500, candidates });
    assert.deepEqual(result.ids, c.expected, c.id);
    assert.equal(
      result.status,
      c.status ?? (c.needs.length === 0 || (c.base ?? []).includes(c.needs[0]) ? "none" : "selected"),
      c.id,
    );
  }
});

test("cycle and unknown cost abstain with no partial result", () => {
  const r = selectSkills({
    needs: ["x"],
    budget: 100,
    candidates: [
      { id: "a", covers: ["x"], tokens: 10, requires: ["b"] },
      { id: "b", covers: [], tokens: 10, requires: ["a"] },
    ],
  });
  assert.equal(r.status, "unresolved");
  assert.deepEqual(r.ids, []);
  const u = selectSkills({
    needs: ["x"],
    budget: 100,
    candidates: [{ id: "a", covers: ["x"], tokens: null }],
  });
  assert.equal(u.status, "unresolved");
});

test("prioriza cardinalidad, tamaño, relevancia e ID estable incluso con mil alternativas", () => {
  const candidates = Array.from({ length: 1000 }, (_, i) => ({
    id: String(i),
    covers: ["x"],
    tokens: 1000 - i,
    score: 1,
  }));
  const choose = (items: SkillOption[]) =>
    selectSkills({ needs: ["x"], budget: 1500, candidates: items }).ids;
  assert.deepEqual(choose(candidates), ["999"]);
  const tied = ["c", "b", "a"].map((id) => ({ id, covers: ["x"], tokens: 1, score: id === "a" ? 0 : 1 }));
  assert.deepEqual(choose(tied), ["b"]);
  assert.deepEqual(choose(tied.reverse()), ["b"]);
  for (const match of ["text", "dependency"] as const) {
    assert.deepEqual(choose([{ id: "x", covers: ["x"], tokens: 1, match }]), []);
  }
  const parent = { id: "x", covers: ["x"], tokens: 1, requires: ["y"] };
  const child = { id: "y", covers: [], tokens: 1, match: "dependency" as const };
  assert.deepEqual(choose([parent, child]), ["x", "y"]);
  assert.deepEqual(choose([parent, { ...child, conflicts: ["x"] }]), []);
  assert.deepEqual(choose([parent, { ...child, match: "text" }]), []);
  assert.deepEqual(choose([parent]), []);
  assert.deepEqual(choose([child, child, parent]), []);
});
