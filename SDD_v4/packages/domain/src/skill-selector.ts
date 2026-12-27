export type SkillOption = {
  id: string;
  covers: string[];
  tokens: number | null;
  requires?: string[];
  conflicts?: string[];
  score?: number;
  match?: "exact" | "text" | "dependency";
};
export type SelectionInput = {
  needs: string[];
  base?: string[];
  budget: number;
  maxSkills?: number;
  candidates: SkillOption[];
};
export type SkillSelectionResult = {
  status: "selected" | "none" | "unresolved";
  ids: string[];
  tokens: number;
  uncovered: string[];
};

export function selectSkills(input: SelectionInput): SkillSelectionResult {
  const base = input.base ?? [];
  const needs = [...new Set(input.needs)].filter((n) => !base.includes(n)).sort();
  if (!needs.length) return { status: "none", ids: [], tokens: 0, uncovered: [] };
  const maxSkills = input.maxSkills ?? 3;
  if (
    !Number.isInteger(maxSkills) ||
    maxSkills < 0 ||
    maxSkills > 3 ||
    !Number.isInteger(input.budget) ||
    input.budget < 0
  )
    return unresolved(needs);
  const byId = new Map<string, SkillOption>();
  for (const candidate of input.candidates) {
    if (!candidate.id || byId.has(candidate.id) || !Array.isArray(candidate.covers)) return unresolved(needs);
    byId.set(candidate.id, candidate);
  }
  const roots = [...byId.values()].filter((c) => c.match !== "text" && c.match !== "dependency");
  let best: { ids: string[]; tokens: number; score: number } | undefined;
  const visit = (selected: Set<string>, pending: Set<string>): void => {
    if (pending.size === 0) {
      const ids = [...selected].sort();
      const full = ids.map((id) => byId.get(id)!);
      const tokens = full.reduce((sum, c) => sum + (c.tokens as number), 0);
      const score = full.reduce((sum, c) => sum + (c.score ?? 0), 0);
      const preferred =
        !best ||
        ids.length < best.ids.length ||
        (ids.length === best.ids.length &&
          (tokens < best.tokens ||
            (tokens === best.tokens &&
              (score > best.score || (score === best.score && ids.join("/") < best.ids.join("/"))))));
      if (preferred) best = { ids, tokens, score };
      return;
    }
    if (selected.size >= maxSkills || (best && selected.size >= best.ids.length)) return;
    const need = [...pending].sort()[0]!;
    const choices = roots
      .filter((c) => c.covers.includes(need) && !selected.has(c.id))
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || a.id.localeCompare(b.id));
    for (const root of choices) {
      const added = new Set<string>();
      const stack = new Set<string>();
      const add = (id: string): boolean => {
        if (stack.has(id)) return false;
        if (selected.has(id) || added.has(id)) return true;
        const c = byId.get(id);
        if (
          selected.size + added.size >= maxSkills ||
          !c ||
          c.match === "text" ||
          !Number.isInteger(c.tokens) ||
          (c.tokens as number) < 0
        )
          return false;
        stack.add(id);
        added.add(id);
        for (const dep of c.requires ?? []) if (!add(dep)) return false;
        stack.delete(id);
        return true;
      };
      if (!add(root.id)) continue;
      const next = new Set([...selected, ...added]);
      if (next.size > maxSkills) continue;
      const all = [...next].map((id) => byId.get(id)!);
      if (all.some((c) => (c.conflicts ?? []).some((x) => next.has(x)))) continue;
      const cost = all.reduce((sum, c) => sum + (c.tokens as number), 0);
      if (cost > input.budget) continue;
      const uncovered = new Set(needs.filter((x) => !all.some((c) => c.covers.includes(x))));
      visit(next, uncovered);
    }
  };
  visit(new Set(), new Set(needs));
  return best ? { status: "selected", ids: best.ids, tokens: best.tokens, uncovered: [] } : unresolved(needs);
}
function unresolved(needs: string[]): SkillSelectionResult {
  return { status: "unresolved", ids: [], tokens: 0, uncovered: needs };
}
