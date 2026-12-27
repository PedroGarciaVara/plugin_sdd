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
      const { draft, requirements } = JSON.parse(prompt.slice(prompt.lastIndexOf("\n\n") + 2)) as {
        draft: { parentId: string | null };
        requirements: { id: string }[];
      };
      // The fixture only models an empty project or a single, explicitly linked origin.
      const parent = requirements.length === 1 && requirements[0]?.id === draft.parentId
        ? draft.parentId : null;
      const uncertain = requirements.length > 0 && !parent;
      await writeFile(resolve(root, "scope-analysis.json"), JSON.stringify({
        classification: parent ? "extend_existing" : "new_requirement",
        compatibility: uncertain ? "uncertain" : "compatible",
        targetRequirementId: parent,
        summary: parent
          ? "Ampliación simulada del único requisito de origen."
          : uncertain ? "El agente de prueba necesita aclarar la compatibilidad."
          : "No hay requisitos vigentes con los que entre en conflicto.",
        relations: parent ? [{ requirementId: parent, relation: "extends", explanation: "Origen explícito." }] : [],
        questions: uncertain ? ["Confirma que esta capacidad no contradice requisitos vigentes."] : [],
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
