import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { AgentSession } from "@sdd-v4/domain";
import type { AgentPersistenceHost } from "../sessions-traces/sqlite-persistence.js";
import { seedLocalImplementation } from "../../project_configuration/scaffold/local-project-seed.js";
import { generateSpecification, generateTaskPlan } from "../../flujo_SDD/artifacts/artifact-generator.js";

export async function runFixtureAgentSession(
  store: AgentPersistenceHost,
  session: AgentSession,
  requirementId: string,
  prompt: string,
): Promise<string> {
  session.status = "running";
  session.updatedAt = new Date().toISOString();
  store.agents.sessions.save(session);
  const root = session.workingDirectory!;
  if (session.phase === "requirements") {
    if (prompt.includes("scope-analysis.json")) {
      const emptyScope = prompt.includes('"requirements":[]');
      await writeFile(resolve(root, "scope-analysis.json"), JSON.stringify({
        classification: "new_requirement",
        compatibility: emptyScope ? "compatible" : "uncertain",
        targetRequirementId: null,
        summary: emptyScope
          ? "No hay requisitos vigentes con los que entre en conflicto."
          : "El agente de prueba no certifica compatibilidad semántica; requiere revisión.",
        relations: [],
        questions: emptyScope ? [] : ["Confirma que esta capacidad no contradice requisitos vigentes."],
      }));
    } else {
      await writeFile(resolve(root, "spec.md"), generateSpecification(
        prompt.toLowerCase().includes("calculadora") ? "CREAR CALCULADORA CIENTIFICA" : prompt,
      ));
    }
  } else if (session.phase === "planning") {
    const specification = await readFile(resolve(root, "spec.md"), "utf8");
    await writeFile(resolve(root, "task_plan.md"), generateTaskPlan(specification));
  } else if (session.phase === "execution") {
    const specification = await readFile(resolve(root, "spec.md"), "utf8");
    await seedLocalImplementation(
      root, requirementId,
      /calculadora/i.test(specification) ? "CREAR CALCULADORA CIENTIFICA" : prompt,
      1,
    );
  } else if (session.phase === "testing") {
    await writeFile(resolve(root, "test-results.md"), "# Test results\n\nEl agente de tests ejecutará la suite del worktree mediante el nodo determinista.\n");
  } else if (session.phase === "documentation") {
    await writeFile(resolve(root, "README.md"), "# Calculadora científica web\n\nAplicación local de calculadora científica.\n\n## Desarrollo\n\nEjecuta `npm test` para verificar el módulo de cálculo.\n");
  }
  return JSON.stringify({ session_id: session.id, agent: session.agentName, phase: session.phase, status: "completed" });
}
