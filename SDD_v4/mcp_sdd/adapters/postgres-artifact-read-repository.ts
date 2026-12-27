import type { Pool } from "pg";
import { PostgresRepositorySupport, PHASES, assertCurrentRequirementApproval, audit, artifactResponse, canonicalJson } from "./postgres-repository-support.js";

type TaskRow = { task_id: string; task_key: string; title: string; objective: string; status: string; acceptance_checks: string[]; input_artifacts: Record<string, unknown>[]; expected_outputs: Record<string, unknown>[]; traceability: Record<string, unknown>[]; current_version: number };

export class PostgresArtifactReadRepository extends PostgresRepositorySupport {
  constructor(pool: Pool) { super(pool); }

  async updateChangePhase(input: {
    projectName: string;
    changeId: string;
    phase: string;
    status: string;
    outputArtifacts: Array<{ artifact_id: string; artifact_type: string; current_version?: number }>;
    idempotencyKey: string;
  }): Promise<Record<string, unknown>> {
    const payload = {
      project_name: input.projectName,
      change_id: input.changeId,
      phase: input.phase,
      status: input.status,
      output_artifacts: input.outputArtifacts,
      idempotency_key: input.idempotencyKey,
    };
    if (!PHASES.includes(input.phase)) throw new Error("CHANGE_PHASE_NOT_FOUND: fase desconocida.");
    if (!["not_started", "in_progress", "blocked", "completed", "superseded"].includes(input.status)) throw new Error("INVALID_STATE_TRANSITION: estado de fase inválido.");
    return this.idempotent(input.projectName, "update_change_phase", input.idempotencyKey, payload, async (client, project) => {
      if (PHASES.indexOf(input.phase) >= 3 && ["in_progress", "completed"].includes(input.status)) {
        await assertCurrentRequirementApproval(client, project.project_id, input.changeId);
      } else {
        const change = await client.query(
          "SELECT change_id FROM core.change WHERE project_id = $1 AND change_id = $2 FOR UPDATE",
          [project.project_id, input.changeId],
        );
        if (change.rowCount !== 1) throw new Error("CHANGE_NOT_FOUND: el cambio no existe.");
      }
      const { rows } = await client.query<{
        change_phase_id: string; status: string; output_artifacts: Array<Record<string, unknown>>;
        blocking_reason: string | null; current_version: number;
      }>(
        `SELECT change_phase_id, status, output_artifacts, blocking_reason, current_version
         FROM core.change_phase WHERE project_id = $1 AND change_id = $2 AND phase = $3 FOR UPDATE`,
        [project.project_id, input.changeId, input.phase],
      );
      const phase = rows[0];
      if (!phase) throw new Error("CHANGE_PHASE_NOT_FOUND: fase no registrada.");
      const outputs = input.outputArtifacts.length ? input.outputArtifacts : phase.output_artifacts;
      if (input.status === "completed" && !outputs.length) throw new Error("PHASE_OUTPUT_ARTIFACTS_REQUIRED: una fase completada necesita salidas.");
      if (phase.status === "completed" && input.status !== "completed") throw new Error("INVALID_STATE_TRANSITION: no se reabre una fase completada.");
      const unchanged = phase.status === input.status && canonicalJson(phase.output_artifacts) === canonicalJson(outputs);
      const version = unchanged ? phase.current_version : phase.current_version + 1;
      if (!unchanged) {
        await client.query(
          `UPDATE core.change_phase SET status = $4, output_artifacts = $5::jsonb,
               blocking_reason = NULLIF($6, ''), current_version = $7, updated_at = now()
           WHERE project_id = $1 AND change_id = $2 AND phase = $3`,
          [project.project_id, input.changeId, input.phase, input.status, JSON.stringify(outputs), "", version],
        );
      }
      await audit(client, "update_change_phase", project.project_id, input.changeId);
      return {
        ok: true,
        project_id: project.project_id,
        change_id: input.changeId,
        artifacts: outputs,
        current_version: version,
        relations: [], error_code: null, message: "Change phase updated", blockers: [],
        recommended_next_tool: null,
        metadata: { phase: input.phase, status: input.status, blocking_reason: unchanged ? phase.blocking_reason : null },
      };
    });
  }

  async listTasks(projectName: string, changeId: string, specificationId: string): Promise<Record<string, unknown>[]> {
    const { rows } = await this.pool.query<TaskRow>(
      `SELECT task_id, task_key, title, objective, status, acceptance_checks, input_artifacts,
              expected_outputs, traceability, current_version
       FROM tasks.task WHERE project_id = (SELECT project_id FROM core.project WHERE name = $1)
         AND change_id = $2 AND specification_id = $3 ORDER BY task_key`,
      [projectName, changeId, specificationId],
    );
    return rows.map((row) => ({
      task_id: row.task_id,
      task_key: row.task_key,
      title: row.title,
      objective: row.objective,
      status: row.status,
      acceptance_checks: row.acceptance_checks,
      input_artifacts: row.input_artifacts,
      expected_outputs: row.expected_outputs,
      traceability: row.traceability,
      current_version: row.current_version,
    }));
  }

  async getChangeContext(projectName: string, changeId: string): Promise<Record<string, unknown>> {
    const project = await this.pool.query<{ project_id: string }>(
      "SELECT project_id FROM core.project WHERE name = $1", [projectName],
    );
    const projectId = project.rows[0]?.project_id;
    if (!projectId) throw new Error("PROJECT_NOT_FOUND: el proyecto no existe.");
    const changes = await this.pool.query(
      `SELECT change_id, project_id, change_key, title, objective, status, current_version, created_at, updated_at
       FROM core.change WHERE project_id = $1 AND change_id = $2`, [projectId, changeId],
    );
    const change = changes.rows[0];
    if (!change) throw new Error("CHANGE_NOT_FOUND: el cambio no existe en el proyecto.");
    const [phaseRows, artifactRows, relationRows] = await Promise.all([
      this.pool.query(
        `SELECT phase, status, input_artifacts, output_artifacts, blocking_reason, current_version
         FROM core.change_phase WHERE project_id = $1 AND change_id = $2`, [projectId, changeId],
      ),
      this.pool.query(
        `SELECT artifact_id, project_id, artifact_key, artifact_type, phase, status, current_version, created_at, updated_at
         FROM core.artifact WHERE project_id = $1`, [projectId],
      ),
      this.pool.query(
        `SELECT source_artifact_id, target_artifact_id, relation_type, status, justification
         FROM core.relation WHERE project_id = $1`, [projectId],
      ),
    ]);
    const byPhase = new Map(phaseRows.rows.map((row) => [String(row.phase), row]));
    const phases = PHASES.filter((phase) => byPhase.has(phase)).map((phase) => ({
      phase,
      status: byPhase.get(phase)?.status,
      output_artifacts: byPhase.get(phase)?.output_artifacts,
      blocking_reason: byPhase.get(phase)?.blocking_reason,
      current_version: byPhase.get(phase)?.current_version,
    }));
    return {
      change,
      phases,
      artifacts: artifactRows.rows,
      traceability: relationRows.rows.map((row) => ({
        source_artifact_id: row.source_artifact_id,
        target_artifact_id: row.target_artifact_id,
        relation_type: row.relation_type,
        status: row.status,
        justification: row.justification,
      })),
    };
  }

  async listCanvasEntities(projectName: string, changeId: string): Promise<{
    requirements: Record<string, unknown>[];
    specifications: Record<string, unknown>[];
    taskPlans: Record<string, unknown>[];
    tasks: Record<string, unknown>[];
    tests: Record<string, unknown>[];
  }> {
    const project = await this.pool.query<{ project_id: string }>(
      "SELECT project_id FROM core.project WHERE name = $1", [projectName],
    );
    const projectId = project.rows[0]?.project_id;
    if (!projectId) throw new Error("PROJECT_NOT_FOUND: el proyecto no existe.");
    const [requirements, specifications, taskPlans, tasks, tests] = await Promise.all([
      this.pool.query(
        `SELECT requirement_id, requirement_key, title, description, current_version
         FROM spec.requirement WHERE project_id = $1 AND change_id = $2 ORDER BY requirement_key`, [projectId, changeId],
      ),
      this.pool.query(
        `SELECT specification_id, spec_key, title, status, text_markdown, current_version, metadata_json
         FROM spec.specification WHERE project_id = $1 AND change_id = $2 ORDER BY spec_key`, [projectId, changeId],
      ),
      this.pool.query(
        `SELECT task_plan_id, specification_id, plan_key, title, objective, status, current_version, metadata_json
         FROM tasks.task_plan WHERE project_id = $1 AND change_id = $2 ORDER BY plan_key`, [projectId, changeId],
      ),
      this.pool.query(
        `SELECT task_id, specification_id, task_key, title, objective, status, current_version,
                acceptance_checks, input_artifacts, expected_outputs, traceability
         FROM tasks.task WHERE project_id = $1 AND change_id = $2 ORDER BY task_key`, [projectId, changeId],
      ),
      this.pool.query(
        `SELECT d.task_id, d.test_id, d.test_key, r.test_revision_id, r.revision, r.digest, r.content AS definition
         FROM verify.test_definition d JOIN verify.test_revision r ON r.test_id = d.test_id
         JOIN tasks.task t ON t.task_id = d.task_id
         WHERE t.project_id = $1 AND t.change_id = $2 ORDER BY d.test_key, r.revision`, [projectId, changeId],
      ),
    ]);
    return {
      requirements: requirements.rows,
      specifications: specifications.rows,
      taskPlans: taskPlans.rows,
      tasks: tasks.rows,
      tests: tests.rows,
    };
  }

  async createTask(input: {
    projectName: string;
    changeId: string;
    taskPlanId: string;
    specificationId: string;
    taskKey: string;
    title: string;
    objective: string;
    inputArtifacts: Record<string, unknown>[];
    expectedOutputs: Record<string, unknown>[];
    acceptanceChecks: string[];
    traceability: Record<string, unknown>[];
    idempotencyKey: string;
  }): Promise<Record<string, unknown>> {
    const payload = {
      project_name: input.projectName,
      change_id: input.changeId,
      task_plan_id: input.taskPlanId,
      specification_id: input.specificationId,
      task_key: input.taskKey,
      title: input.title,
      objective: input.objective,
      input_artifacts: input.inputArtifacts,
      expected_outputs: input.expectedOutputs,
      acceptance_checks: input.acceptanceChecks,
      traceability: input.traceability,
      status: "ready",
      idempotency_key: input.idempotencyKey,
    };
    if (!input.inputArtifacts.length || !input.expectedOutputs.length || !input.acceptanceChecks.length || !input.traceability.length) {
      throw new Error("TASK_CONTRACT_INCOMPLETE: la tarea lista exige entradas, salidas, checks y trazabilidad.");
    }
    return this.idempotent(input.projectName, "create_task", input.idempotencyKey, payload, async (client, project) => {
      await assertCurrentRequirementApproval(client, project.project_id, input.changeId);
      const { rows: prerequisites } = await client.query<{ plan_status: string; plan_specification_id: string; spec_status: string }>(
        `SELECT p.status AS plan_status, p.specification_id AS plan_specification_id, s.status AS spec_status
         FROM tasks.task_plan p JOIN spec.specification s
           ON s.project_id = p.project_id AND s.change_id = p.change_id AND s.specification_id = p.specification_id
         WHERE p.project_id = $1 AND p.change_id = $2 AND p.task_plan_id = $3 AND s.specification_id = $4
         FOR UPDATE OF p, s`,
        [project.project_id, input.changeId, input.taskPlanId, input.specificationId],
      );
      const prerequisite = prerequisites[0];
      if (!prerequisite || prerequisite.plan_specification_id !== input.specificationId) throw new Error("TASK_PLAN_NOT_FOUND: plan y SPEC no corresponden.");
      if (prerequisite.plan_status !== "approved" || prerequisite.spec_status !== "approved") throw new Error("TASK_CONTRACT_INCOMPLETE: plan y SPEC deben estar aprobados.");
      const { rows } = await client.query<TaskRow>(
        `INSERT INTO tasks.task(
           project_id, change_id, task_plan_id, specification_id, task_key, title, objective,
           status, current_version, input_artifacts, expected_outputs, acceptance_checks, traceability
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'ready', 1, $8::jsonb, $9::jsonb, $10::jsonb, $11::jsonb)
         RETURNING task_id, task_key, title, objective, status, acceptance_checks, input_artifacts,
                   expected_outputs, traceability, current_version`,
        [project.project_id, input.changeId, input.taskPlanId, input.specificationId, input.taskKey,
          input.title, input.objective, JSON.stringify(input.inputArtifacts), JSON.stringify(input.expectedOutputs),
          JSON.stringify(input.acceptanceChecks), JSON.stringify(input.traceability)],
      );
      const task = rows[0];
      if (!task) throw new Error("PostgreSQL no devolvió la tarea.");
      return artifactResponse(project.project_id, input.changeId, task.task_id, "task", task.current_version, {
        task_id: task.task_id,
        task_key: task.task_key,
        title: task.title,
        objective: task.objective,
        status: task.status,
        acceptance_checks: task.acceptance_checks,
        input_artifacts: task.input_artifacts,
        expected_outputs: task.expected_outputs,
        traceability: task.traceability,
        current_version: task.current_version,
      }, "Task created");
    });
  }

}
