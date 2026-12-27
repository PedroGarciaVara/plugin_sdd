import type { ExecutionTask } from "@sdd-v4/domain";
import type { McpTrace } from "../ports/traceability.js";
import { artifactId, textId } from "./mcp-envelope.js";
import type { PostgresArtifactRepository } from "./postgres-artifact-repository.js";
import type { McpSddHostBridge } from "./mcp-sdd-host-bridge.js";

export async function synchronizeMcpCompletion(
  transport: McpSddHostBridge,
  artifacts: PostgresArtifactRepository,
  trace: McpTrace,
  projectName: string,
  taskPlanMarkdown: string,
  summary: string,
  authors: Record<string, string>,
): Promise<McpTrace> {
  if (!trace.specificationId || !trace.taskPlanId) {
    throw new Error("Spec y task plan canónicos son obligatorios para sincronizar tareas.");
  }
  const locator = { project_name: projectName, change_id: trace.changeId };
  const tasks = await materializeMcpTasks(artifacts, trace, projectName, taskPlanMarkdown);
  const taskIds = tasks.map((task) => task.id);
  for (const [index, task] of tasks.entries()) {
    const listed = await artifacts.listTaskTests(projectName, trace.changeId, task.id);
    const proposed = Array.isArray(listed.metadata.tests) ? listed.metadata.tests : [];
    if (proposed.length === 0) {
      await artifacts.proposeTaskTest({
        projectName,
        changeId: trace.changeId,
        taskId: task.id,
        testKey: `TEST-${String(index + 1).padStart(2, "0")}-${trace.requirementId.slice(0, 8)}`,
        expectedRevision: 0,
        idempotencyKey: `test-${task.id}`,
        definition: {
          description: `Verificación determinista de ${task.title}`,
          mode: "script",
          runner: "python_unittest",
          expected_result: "PASS con evidencia host-owned de la suite ejecutada por SDD v4.",
          acceptance_checks: task.acceptanceChecks,
          required: true,
          procedure: [
            "Comprobar el entregable declarado de la tarea.",
            "Ejecutar la suite de regresión sobre el commit aprobado.",
          ],
          additional_task_ids: [],
          execution_stage: "task",
        },
      });
    }
  }
  const execution = await transport.hostDecision("execute_tasks", {
    ...locator,
    reviews: trace.reviews,
    git_commit: trace.gitCommit,
    authors,
    task_ids: taskIds,
  }) as { run_id: string };
  if (!execution || typeof execution.run_id !== "string" || !execution.run_id) {
    throw new Error(`El host completó la decisión sin devolver run_id (campos: ${Object.keys(execution ?? {}).join(", ") || "ninguno"}).`);
  }
  const report = await artifacts.createVerificationReport({
    projectName,
    changeId: trace.changeId,
    taskPlanId: trace.taskPlanId,
    reportKey: `VERIFY-${trace.requirementId}`,
    title: `Verificación ${trace.requirementId}`,
    summary,
    status: "passed",
    verifiedBy: "sdd-v4-agentic",
    metadata: {
      source: "sdd-v4",
      git_commit: trace.gitCommit,
      execution_run_id: execution.run_id,
      task_count: tasks.length,
      deterministic_checks: summary,
    },
    idempotencyKey: `verification-report-${trace.requirementId}`,
  });
  const phaseOutputs = [
    { phase: "init", refs: [{ artifact_id: trace.requirementId, artifact_type: "requirement" }] },
    { phase: "explore", refs: [{ artifact_id: trace.requirementId, artifact_type: "requirement" }] },
    { phase: "propose", refs: [{ artifact_id: trace.requirementId, artifact_type: "requirement" }] },
    { phase: "spec", refs: [{ artifact_id: trace.specificationId, artifact_type: "specification" }] },
    { phase: "design", refs: [{ artifact_id: trace.taskPlanId, artifact_type: "task_plan" }] },
    { phase: "tasks", refs: [{ artifact_id: trace.taskPlanId, artifact_type: "task_plan" }] },
    { phase: "apply", refs: taskIds.map((id) => ({ artifact_id: id, artifact_type: "task" })) },
    { phase: "verify", refs: [
      ...taskIds.map((id) => ({ artifact_id: id, artifact_type: "task" })),
      { artifact_id: artifactId(report, "verification_report"), artifact_type: "verification_report" },
    ] },
  ];
  for (const phase of phaseOutputs) {
    await artifacts.updateChangePhase({
      projectName,
      changeId: trace.changeId,
      phase: phase.phase,
      status: "completed",
      outputArtifacts: phase.refs,
      idempotencyKey: `phase-${trace.changeId}-${phase.phase}-completed-${phase.refs.map((ref) => ref.artifact_id).join("-")}`,
    });
  }
  return { ...trace, executionRunId: execution.run_id };
}

export async function materializeMcpTasks(
  artifacts: PostgresArtifactRepository,
  trace: McpTrace,
  projectName: string,
  taskPlanMarkdown: string,
): Promise<ExecutionTask[]> {
  if (!trace.specificationId || !trace.taskPlanId
    || trace.specificationStatus !== "approved"
    || trace.taskPlanStatus !== "approved") {
    throw new Error("Spec y task plan canónicos aprobados son obligatorios antes de crear tareas.");
  }
  const lines = taskPlanMarkdown
    .split(/\r?\n/)
    .map((line) => /^\d+\.\s+(.+)/.exec(line)?.[1])
    .filter((line): line is string => Boolean(line));
  const existing = await artifacts.listTasks(projectName, trace.changeId, trace.specificationId);
  const result: ExecutionTask[] = [];
  for (const [index, title] of lines.entries()) {
    const key = `T-${String(index + 1).padStart(2, "0")}-${trace.requirementId.slice(0, 8)}`;
    const previous = existing.find((task) => task.task_key === key);
    let id = textId(previous ?? {}, ["task_id", "artifact_id", "id"]);
    const acceptanceChecks = Array.isArray(previous?.acceptance_checks)
      ? previous.acceptance_checks.filter((check): check is string => typeof check === "string")
      : [`La tarea "${title}" queda implementada y su verificación es PASS.`];
    if (!id) {
      id = artifactId(await artifacts.createTask({
        projectName,
        changeId: trace.changeId,
        taskPlanId: trace.taskPlanId,
        specificationId: trace.specificationId,
        taskKey: key,
        title,
        objective: title,
        inputArtifacts: [
          { artifact_type: "specification", artifact_id: trace.specificationId },
          { artifact_type: "task_plan", artifact_id: trace.taskPlanId },
        ],
        expectedOutputs: [{
          path: title.match(/\[([\w./-]+)\]\s*$/)?.[1] ?? "test-results.md",
          description: title,
        }],
        acceptanceChecks,
        traceability: [
          { requirement_id: trace.requirementId },
          { specification_id: trace.specificationId },
        ],
        idempotencyKey: `task-${key}`,
      }), "task");
    }
    result.push({ id, key, title, objective: title, acceptanceChecks, status: "ready" });
  }
  return result;
}

export async function acceptMcpFinalValidation(
  transport: McpSddHostBridge,
  artifacts: PostgresArtifactRepository,
  trace: McpTrace,
  projectName: string,
): Promise<McpTrace> {
  const { archive_id: archiveId } = await transport.hostDecision("accept_execution", {
    project_name: projectName,
    change_id: trace.changeId,
    git_commit: trace.gitCommit,
    reviews: trace.reviews,
  }) as { archive_id: string };
  await artifacts.updateChangePhase({
    projectName,
    changeId: trace.changeId,
    phase: "archive",
    status: "completed",
    outputArtifacts: [{ artifact_id: archiveId, artifact_type: "archive_record" }],
    idempotencyKey: `phase-${trace.changeId}-archive-${archiveId}`,
  });
  return { ...trace, archiveId };
}
