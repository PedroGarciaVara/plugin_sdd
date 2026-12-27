export type SkillIntentPhase =
  | "requirements"
  | "planning"
  | "execution"
  | "testing"
  | "documentation";
export type SkillNeed = { domain: string; capability: string };

// Pilot vocabulary. Keep negated clauses and background technologies out of the query.
export function inferSkillNeeds(phase: SkillIntentPhase, goal: string): SkillNeed[] {
  const text = goal.slice(0, 8000).toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  const needs = new Map<string, SkillNeed>();
  for (const sentence of text.split(/[.;\n]/)) {
    const clause = sentence.split(
      /\b(?:sin|no(?!\s+hay\b)|excepto|without|excluding|do not|don't|never)\b/,
    )[0]!;
    const has = (pattern: RegExp) => pattern.test(clause);
    const add = (domain: string, capability: string) => needs.set(capability, { domain, capability });
    const api = has(/\b(api|endpoint|ruta)\b/);
    const paging = has(/\b(paginar|paginacion|pagination|paginate|paginas|pages)\b/);
    const build = has(/\b(implementar|implement|build|add|anadir|crear|create)\b/);

    if (phase === "execution") {
      if (api && paging && (build || has(/\b(paginar|paginate)\b/))) {
        const cursor = has(/\bcursor\b/);
        const offset = has(/\b(desplazamiento|offset)\b/);
        if (cursor) add("backend", "api.cursor");
        if (offset) add("backend", "api.offset");
        if (!cursor && !offset) add("backend", "api.page");
      }
      if (
        build &&
        has(/\b(ui|interfaz|interface|selector|control|table|tabla)\b/) &&
        has(/\b(pagina|page)\b/)
      )
        add("frontend", "ui.page");
      if (
        has(/\b(calcular|calculate|compute)\b/) &&
        has(/\b(acumulad\w*|year[ -]to[ -]date|ytd)\b/) &&
        has(/\b(dax|power\s*bi)\b/)
      )
        add("powerbi", "dax.ytd");
      if (build && has(/\bmerge\b/) && has(/\b(delta|databricks)\b/)) add("databricks", "delta.merge");
      if (api && has(/\b(validar|validate)\b/) && has(/\b(entrada|input)\b/)) add("backend", "api.validate");
      if (api && has(/\b(normalizar|normalize)\b/) && has(/\b(error|errores|errors)\b/))
        add("backend", "api.errors");
    }
    if (phase === "testing" && api && paging && has(/\b(probar|test|verify|verificar)\b/))
      add("backend", "api.page.test");
    if (phase === "requirements" && has(/\b(especificar|specify|define|calculadora)\b/) && has(/\b(web|interfaz|interface|cientifica|scientific)\b/))
      add("frontend", "web.calculator.requirement");
    if (phase === "planning" && has(/\b(planificar|plan|planear|calculator|calculadora)\b/) && has(/\b(web|interfaz|interface|cientifica|scientific)\b/))
      add("frontend", "web.calculator.plan");
    if (phase === "execution" && has(/\b(implementar|implement|build|add|anadir|crear|create|calculator|calculadora)\b/) && has(/\b(calculadora|calculator)\b/) && has(/\b(web|interfaz|interface|cientifica|scientific|html|javascript)\b/))
      add("frontend", "web.calculator.implementation");
    if (phase === "testing" && has(/\b(probar|test|verify|verificar|calculadora|calculator)\b/) && has(/\b(web|interfaz|interface|cientifica|scientific|html|javascript)\b/))
      add("frontend", "web.calculator.testing");
    if (phase === "documentation" && has(/\b(documentar|document|readme|operacion|operation|calculadora|calculator)\b/) && has(/\b(web|interfaz|interface|cientifica|scientific|html|javascript)\b/))
      add("frontend", "web.calculator.documentation");
    if (
      phase === "requirements" &&
      has(/\b(especificar|specify|define)\b/) &&
      has(/\b(dialogo|dialog)\b/) &&
      has(/\b(teclado|keyboard|navegacion|navigation)\b/)
    )
      add("frontend", "dialog.criteria");
    if (
      phase === "planning" &&
      has(/\b(planificar|plan|planear)\b/) &&
      has(/\b(migracion|migration)\b/) &&
      has(/\b(delta|databricks)\b/)
    )
      add("databricks", "delta.plan");
  }
  return [...needs.values()];
}
