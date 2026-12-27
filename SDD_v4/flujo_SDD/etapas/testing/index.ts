import { randomUUID } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { audit } from "../../application/workflow-policy.js";
import type { WorkflowDependencies } from "../../grafo/workflow-node.js";
import { workflowNode } from "../../grafo/workflow-node.js";

export const testingNode = ({ agents, store }: WorkflowDependencies) => workflowNode(store, async (state) => {
  if (state.refinement && state.worktreePath) {
    const spec = join(state.worktreePath, "spec.md");
    if (await readFile(spec, "utf8") !== state.specMarkdown) {
      const temporary = join(state.worktreePath, `.spec-${randomUUID()}`);
      await writeFile(temporary, state.specMarkdown, { flag: "wx" });
      await rename(temporary, spec);
    }
  }
  const index = state.executionTaskIndex ?? state.refinementIndex ?? 0;
  const task = state.executionTasks[index];
  const tasks = [task];
  const discoverySessions: string[] = [];
  for (const current of tasks) {
    const session = await agents.launch({
      projectId: state.projectId,
      requirementId: state.requirementId,
      ...(current ? { task: current } : {}),
      attempt: state.attempt,
      operation: {
        node: "testing",
        goal: current ? [current.objective, ...current.acceptanceChecks].join("\n") : state.specMarkdown,
      },
      phase: "testing",
      workingDirectory: state.worktreePath!,
      prompt: current
        ? [
            `VALIDAR TAREA: ${current.key} — ${current.title}`,
            `CRITERIOS:\n${current.acceptanceChecks.map(check => `- ${check}`).join("\n")}`,
            "Añade o ajusta únicamente las pruebas de esta tarea, ejecútalas y actualiza test-results.md.",
          ].join("\n\n")
        : "Ejecuta y completa las pruebas del cambio descrito en spec.md. Actualiza test-results.md.",
    });
    discoverySessions.push(session.id);
  }
  const more = state.executionTasks.length > 1 && index + 1 < state.executionTasks.length;
  return {
    stage: more ? "testing" : "capture_testing",
    executionTaskIndex: state.executionTasks.length ? (more ? index + 1 : state.executionTasks.length) : 0,
    discoverySessions: [...(index ? state.discoverySessions ?? [] : []), ...discoverySessions],
    terminalStatus: "running",
    events: audit(state, "testing", `${task ? `${task.key}: ` : ""}test-agent añadió y verificó pruebas.${more ? " Continúa con la siguiente tarea." : ""}`),
  };
});
