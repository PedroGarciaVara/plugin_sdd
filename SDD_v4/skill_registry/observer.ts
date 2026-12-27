import { Pool } from "pg";
import type { SkillDocumentDelivery } from "./ports.js";
import { createSkillRegistryFacade } from "./facade.js";
import { CopilotProjectContextAgent } from "./selection/context-agent.js";
import { CopilotSkillSelectionAgent } from "./selection/skill-agent.js";
import { PostgresCatalog } from "./catalog/postgres-catalog.js";
import { SkillResolver } from "./selection/skill-resolver.js";
import { postgresSkillDocumentDelivery } from "./selection/skill-document-delivery.js";

export { PostgresCatalog } from "./catalog/postgres-catalog.js";
export { SkillResolver, validateContextSelection } from "./selection/skill-resolver.js";
export { postgresSkillDocumentDelivery } from "./selection/skill-document-delivery.js";
export type { Candidate, Catalog, ProjectContextAgent, SkillSelectionAgent, DiscoveryNeed, Operation, SkillDocumentDelivery } from "./ports.js";

// Explicit opt-in for one project and a list of phases. Consume the host-only
// secret before any child process is launched. The server never runs migrations.
export function configureObservation(env: NodeJS.ProcessEnv) {
  const mode = env.SDD_SKILL_MODE;
  const url = env.SDD_SKILL_DATABASE_URL;
  delete env.SDD_SKILL_DATABASE_URL;
  if (mode !== "observe" && mode !== "active") return;
  const project = env.SDD_SKILL_PROJECT;
  const phases = env.SDD_SKILL_PHASES?.split(",").map((value) => value.trim()) ??
    ["requirements","planning","execution","testing","documentation"];
  const tokenizer = env.SDD_SKILL_TOKENIZER;
  const validPhases=new Set(["requirements","planning","execution","testing","documentation"]);
  if (!project || !phases.length || phases.some(phase=>!validPhases.has(phase)) || !tokenizer || !url) return;
  try {
    const parsed = new URL(url);
    if (
      !["postgres:", "postgresql:"].includes(parsed.protocol) ||
      parsed.hostname !== "127.0.0.1" ||
      parsed.search ||
      parsed.hash ||
      !parsed.username ||
      !parsed.password ||
      !/^\/[\w-]+$/.test(parsed.pathname)
    )
      return;
    const pool = new Pool({
      host: "127.0.0.1",
      port: Number(parsed.port || 5432),
      database: parsed.pathname.slice(1),
      user: decodeURIComponent(parsed.username),
      password: decodeURIComponent(parsed.password),
      connectionTimeoutMillis: 500,
      statement_timeout: 800,
      max: 3,
      options: "-c role=sdd_registry_delivery",
    });
    pool.on("error", () => console.warn("skill_registry no disponible en observación."));
    const resolver = new SkillResolver(
      new PostgresCatalog(pool),
      (scope) => (project === "*" || scope.projectId === project) && phases.includes(scope.phase),
      tokenizer,
      new CopilotProjectContextAgent(),
      new CopilotSkillSelectionAgent(),
    );
    const activeDelivery = postgresSkillDocumentDelivery(pool);
    const delivery: SkillDocumentDelivery = mode === "active"
      ? { ...activeDelivery, mode: "active" }
      : { mode: "observe", async read() { return []; } };
    return createSkillRegistryFacade({
      resolver,
      delivery,
      close: () => pool.end(),
    });
  } catch {
    return;
  }
}
