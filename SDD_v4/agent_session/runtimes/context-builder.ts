/** Stable, layered prompt prefix builder. Runtime-specific discovery stays at the call site. */
export interface ContextLayers {
  systemRules: string;
  projectContext: string;
  domainContext: string;
  activeSkills: string;
  task: string;
}

export interface ContextBudget {
  total?: number;
  /** Approximate token ceilings; deterministic estimate of four characters per token. */
  systemRules: number;
  projectContext: number;
  domainContext: number;
  activeSkills: number;
  task: number;
}

export const DEFAULT_CONTEXT_BUDGET: ContextBudget = {
  total: 9_000,
  systemRules: 500,
  projectContext: 1_000,
  domainContext: 200,
  activeSkills: 1_500,
  task: 7_000,
};

const ordered = [
  ["system_rules", "systemRules"],
  ["project_context", "projectContext"],
  ["domain_context", "domainContext"],
  ["active_skills", "activeSkills"],
  ["task", "task"],
] as const;

/** Limits each static layer independently and emits a stable Markdown/XML prefix. */
export function buildLayeredContext(layers: ContextLayers, budget: ContextBudget = DEFAULT_CONTEXT_BUDGET): string {
  const sections = ordered.map(([tag, key]) => {
    const body = layers[key].trim();
    const limit = Math.max(0, Math.floor(budget[key] * 4));
    if (["systemRules", "activeSkills", "task"].includes(key) && body.length > limit) {
      throw new RangeError(`${tag} exceeds its context budget (${Math.ceil(body.length / 4)} estimated tokens > ${budget[key]}).`);
    }
    return { tag, key, body: body.length <= limit ? body : body.slice(0, limit).trimEnd() };
  });
  const totalLimit = Math.max(0, Math.floor((budget.total ?? ordered.reduce((sum, [, key]) => sum + budget[key], 0)) * 4));
  const protectedLength = sections
    .filter(({ key }) => key !== "projectContext")
    .reduce((sum, section) => sum + section.body.length, 0);
  if (protectedLength > totalLimit) {
    throw new RangeError(`Protected context layers exceed the total budget (${Math.ceil(protectedLength / 4)} estimated tokens > ${Math.floor(totalLimit / 4)}).`);
  }
  const project = sections.find(({ key }) => key === "projectContext");
  if (project) project.body = project.body.slice(0, Math.max(0, totalLimit - protectedLength)).trimEnd();
  return sections.map(({ tag, body }) => `<${tag}>\n${escapeLayer(body)}\n</${tag}>`).join("\n\n");
}

function escapeLayer(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
import { open, readdir } from "node:fs/promises";
import { constants } from "node:fs";
import { join, relative } from "node:path";

const excluded = new Set([".git", "node_modules", "dist", "__pycache__", ".data", "bin", "coverage"]);

/** Reads only shallow filenames and package manifests; no file bodies or secret files. */
export async function discoverProjectContext(root: string, depth = 2, maxEntries = 500): Promise<string> {
  const paths: string[] = [];
  let visited = 0;
  async function walk(dir: string, level: number): Promise<void> {
    if (level > depth) return;
    let entries;
    try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => a.name.localeCompare(b.name, "en"));
    for (const e of entries) {
      if (visited >= maxEntries) return;
      visited += 1;
      if (e.name.startsWith(".") || excluded.has(e.name) || e.isSymbolicLink()) continue;
      const path = join(dir, e.name);
      if (e.isDirectory()) await walk(path, level + 1);
      else if (/\.(ts|tsx|js|jsx|py|go|rs|java|md|json|toml|yaml|yml)$/.test(e.name)) paths.push(relative(root, path).replaceAll("\\", "/"));
    }
  }
  await walk(root, 0);
  paths.sort();
  const manifests: string[] = [];
  const commands: string[] = [];
  for (const name of ["package.json", "pyproject.toml", "Cargo.toml", "go.mod"]) {
    try {
      const path = join(root, name);
      const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      let content: string;
      try {
        const stat = await file.stat();
        if (!stat.isFile() || stat.size > 64_000) continue;
        content = await file.readFile("utf8");
      } finally { await file.close(); }
      let version: string;
      if (name === "package.json") {
        const manifest = JSON.parse(content) as {name?:unknown;version?:unknown;engines?:{node?:unknown};scripts?:Record<string,unknown>};
        const safe = (value:unknown) => typeof value === "string" && /^[\w@./^~<>= *-]{1,120}$/.test(value) ? value : "";
        version = [safe(manifest.name),safe(manifest.version),safe(manifest.engines?.node)].filter(Boolean).join(" ");
        for (const key of ["build","lint","test","typecheck"]) {
          if (typeof manifest.scripts?.[key] === "string") commands.push(`npm run ${key}`);
        }
      } else {
        version = content.split(/\r?\n/).flatMap(line =>
          line.trim().match(/^(?:python_requires|requires-python|rust-version|go)\s*(?:=\s*)?["']?([\d.^~<>= ,*-]{1,40})["']?$/i)?.[0] ?? [],
        ).slice(0,4).join(" ");
      }
      manifests.push(`${name}: ${version || "sin campos de versión permitidos"}`);
    } catch { /* manifest absent */ }
  }
  return [`## Stack y versiones\n${manifests.sort().join("\n") || "No se detectó manifiesto raíz."}`, `## Comandos detectados\n${commands.join("\n") || "No se detectaron comandos canónicos."}`, `## Mapa (profundidad ${depth})\n${paths.join("\n")}`].join("\n\n");
}
