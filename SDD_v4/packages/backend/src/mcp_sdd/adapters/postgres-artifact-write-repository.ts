import type { Pool } from "pg";
import { PostgresRepositorySupport, PHASES, audit, assertCurrentRequirementApproval, artifactResponse, validateExecutionMetadata } from "./postgres-repository-support.js";

type ChangeRow = { change_id: string; change_key: string; title: string; current_version: number };
type RequirementRow = { requirement_id: string; requirement_key: string; title: string; description: string; current_version: number };
type SpecificationRow = { specification_id: string; spec_key: string; title: string; status: string; text_markdown: string; current_version: number; metadata_json: Record<string, unknown> };
type TaskPlanRow = { task_plan_id: string; plan_key: string; title: string; objective: string; status: string; current_version: number; metadata_json: Record<string, unknown> };
type VerificationReportRow = { verification_report_id: string; report_key: string; title: string; status: string; summary: string; current_version: number; verified_by: string | null; metadata_json: Record<string, unknown> };

export class PostgresArtifactWriteRepository extends PostgresRepositorySupport {
  constructor(pool: Pool) { super(pool); }

  async createVerificationReport(input: {
    projectName: string;
    changeId: string;
    taskPlanId: string;
    reportKey: string;
    title: string;
    summary: string;
    status: "draft" | "passed" | "failed" | "blocked";
    verifiedBy: string;
    metadata: Record<string, unknown>;
    idempotencyKey: string;
  }): Promise<Record<string, unknown>> {
    const payload = {
      project_name: input.projectName,
      change_id: input.changeId,
      task_plan_id: input.taskPlanId,
      report_key: input.reportKey,
      title: input.title,
      summary: input.summary,
      status: input.status,
      verified_by: input.verifiedBy,
      metadata: input.metadata,
      idempotency_key: input.idempotencyKey,
    };
    return this.idempotent(input.projectName, "create_verification_report", input.idempotencyKey, payload, async (client, project) => {
      await assertCurrentRequirementApproval(client, project.project_id, input.changeId);
      const { rows } = await client.query<VerificationReportRow>(
        `SELECT verification_report_id, report_key, title, status, summary, current_version, verified_by, metadata_json
         FROM verify.verification_report WHERE project_id = $1 AND change_id = $2 AND report_key = $3 FOR UPDATE`,
        [project.project_id, input.changeId, input.reportKey],
      );
      const current = rows[0];
      let report: VerificationReportRow;
      if (current) {
        const { rows: updated } = await client.query<VerificationReportRow>(
          `UPDATE verify.verification_report SET task_plan_id = $4, title = $5, status = $6,
               summary = $7, verified_by = $8, metadata_json = $9::jsonb, current_version = current_version + 1
           WHERE project_id = $1 AND change_id = $2 AND verification_report_id = $3
           RETURNING verification_report_id, report_key, title, status, summary, current_version, verified_by, metadata_json`,
          [project.project_id, input.changeId, current.verification_report_id, input.taskPlanId,
            input.title, input.status, input.summary, input.verifiedBy, JSON.stringify(input.metadata)],
        );
        report = updated[0]!;
      } else {
        const { rows: inserted } = await client.query<VerificationReportRow>(
          `INSERT INTO verify.verification_report(
             project_id, change_id, task_plan_id, report_key, title, status, summary,
             current_version, verified_by, metadata_json
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, 1, $8, $9::jsonb)
           RETURNING verification_report_id, report_key, title, status, summary, current_version, verified_by, metadata_json`,
          [project.project_id, input.changeId, input.taskPlanId, input.reportKey, input.title,
            input.status, input.summary, input.verifiedBy, JSON.stringify(input.metadata)],
        );
        report = inserted[0]!;
      }
      await client.query("UPDATE core.change SET current_version = current_version + 1 WHERE project_id = $1 AND change_id = $2", [project.project_id, input.changeId]);
      return artifactResponse(project.project_id, input.changeId, report.verification_report_id,
        "verification_report", report.current_version, report as unknown as Record<string, unknown>, "Verification report created");
    });
  }

  async createChange(input: {
    projectName: string;
    changeKey: string;
    title: string;
    objective: string;
    idempotencyKey: string;
  }): Promise<Record<string, unknown>> {
    const payload = {
      project_name: input.projectName,
      change_key: input.changeKey,
      title: input.title,
      objective: input.objective,
      idempotency_key: input.idempotencyKey,
    };
    return this.idempotent(input.projectName, "create_change", input.idempotencyKey, payload, async (client, project) => {
      const { rows } = await client.query<ChangeRow>(
        `INSERT INTO core.change(project_id, change_key, title, objective, status, current_version)
         VALUES ($1, $2, $3, $4, 'draft', 1)
         ON CONFLICT (project_id, change_key) DO UPDATE SET change_key = EXCLUDED.change_key
         RETURNING change_id, change_key, title, current_version`,
        [project.project_id, input.changeKey, input.title, input.objective],
      );
      const change = rows[0];
      if (!change) throw new Error("PostgreSQL no devolvió el cambio creado.");
      await client.query(
        `INSERT INTO core.change_phase(project_id, change_id, phase, status, current_version, input_artifacts, output_artifacts)
         SELECT $1, $2, phase, 'not_started', 0, '[]'::jsonb, '[]'::jsonb
         FROM unnest($3::text[]) AS phase
         ON CONFLICT (project_id, change_id, phase) DO NOTHING`,
        [project.project_id, change.change_id, PHASES],
      );
      await audit(client, "create_change", project.project_id, change.change_id);
      return {
        ok: true,
        project_id: project.project_id,
        change_id: change.change_id,
        current_version: change.current_version,
        relations: [],
        error_code: null,
        message: "Change created",
        blockers: [],
        recommended_next_tool: null,
        metadata: { change_key: change.change_key, title: change.title },
      };
    });
  }

  async createRequirement(input: {
    projectName: string;
    changeId: string;
    requirementKey: string;
    title: string;
    description: string;
    idempotencyKey: string;
  }): Promise<Record<string, unknown>> {
    const payload = {
      project_name: input.projectName,
      change_id: input.changeId,
      requirement_key: input.requirementKey,
      title: input.title,
      description: input.description,
      idempotency_key: input.idempotencyKey,
    };
    return this.idempotent(input.projectName, "create_requirement", input.idempotencyKey, payload, async (client, project) => {
      const change = await client.query(
        `SELECT change_id FROM core.change WHERE project_id = $1 AND change_id = $2 FOR UPDATE`,
        [project.project_id, input.changeId],
      );
      if (change.rowCount !== 1) throw new Error("El cambio no existe en el proyecto.");
      const { rows } = await client.query<RequirementRow>(
        `INSERT INTO spec.requirement(project_id, change_id, requirement_key, title, description, current_version)
         VALUES ($1, $2, $3, $4, $5, 1)
         RETURNING requirement_id, requirement_key, title, description, current_version`,
        [project.project_id, input.changeId, input.requirementKey, input.title, input.description],
      );
      const requirement = rows[0];
      if (!requirement) throw new Error("PostgreSQL no devolvió el requisito creado.");
      const summary = {
        requirement_id: requirement.requirement_id,
        requirement_key: requirement.requirement_key,
        title: requirement.title,
        description: requirement.description,
        current_version: requirement.current_version,
      };
      return {
        ok: true,
        project_id: project.project_id,
        change_id: input.changeId,
        artifacts: [{ artifact_id: requirement.requirement_id, artifact_type: "requirement", current_version: requirement.current_version }],
        current_version: requirement.current_version,
        relations: [],
        error_code: null,
        message: "Requirement created",
        blockers: [],
        recommended_next_tool: null,
        metadata: summary,
      };
    });
  }

  async createSpecification(input: {
    projectName: string;
    changeId: string;
    specKey: string;
    title: string;
    requirementIds: string[];
    textMarkdown: string;
    metadata: Record<string, unknown>;
    idempotencyKey: string;
  }): Promise<Record<string, unknown>> {
    const payload = {
      project_name: input.projectName,
      change_id: input.changeId,
      spec_key: input.specKey,
      title: input.title,
      requirement_ids: input.requirementIds,
      status: "draft",
      text_markdown: input.textMarkdown,
      metadata_json: input.metadata,
      idempotency_key: input.idempotencyKey,
    };
    validateExecutionMetadata(input.metadata);
    return this.idempotent(input.projectName, "create_specification", input.idempotencyKey, payload, async (client, project) => {
      await assertCurrentRequirementApproval(client, project.project_id, input.changeId);
      const requirements = await client.query<{ requirement_id: string }>(
        `SELECT requirement_id FROM spec.requirement
         WHERE project_id = $1 AND change_id = $2 AND requirement_id = ANY($3::uuid[])`,
        [project.project_id, input.changeId, input.requirementIds],
      );
      if (requirements.rowCount !== input.requirementIds.length || input.requirementIds.length === 0) {
        throw new Error("SPEC: los requisitos deben existir dentro del cambio.");
      }
      const metadata = { ...input.metadata, requirement_ids: input.requirementIds };
      const { rows } = await client.query<SpecificationRow>(
        `INSERT INTO spec.specification(
           project_id, change_id, spec_key, title, status, text_markdown, current_version,
           metadata_json, approved_at
         ) VALUES ($1, $2, $3, $4, 'draft', $5, 1, $6::jsonb, NULL)
         RETURNING specification_id, spec_key, title, status, text_markdown, current_version, metadata_json`,
        [project.project_id, input.changeId, input.specKey, input.title, input.textMarkdown, JSON.stringify(metadata)],
      );
      const specification = rows[0];
      if (!specification) throw new Error("PostgreSQL no devolvió la SPEC creada.");
      return artifactResponse(project.project_id, input.changeId, specification.specification_id,
        "specification", specification.current_version, {
          specification_id: specification.specification_id,
          spec_key: specification.spec_key,
          title: specification.title,
          status: specification.status,
          current_version: specification.current_version,
          requirement_ids: input.requirementIds,
        }, "Specification created");
    });
  }

  async reviseSpecification(input: {
    projectName: string;
    changeId: string;
    specificationId: string;
    expectedVersion: number;
    textMarkdown: string;
    metadata: Record<string, unknown>;
    idempotencyKey: string;
  }): Promise<Record<string, unknown>> {
    const payload = {
      project_name: input.projectName,
      change_id: input.changeId,
      specification_id: input.specificationId,
      expected_version: input.expectedVersion,
      status: "draft",
      text_markdown: input.textMarkdown,
      metadata_json: input.metadata,
      idempotency_key: input.idempotencyKey,
    };
    validateExecutionMetadata(input.metadata);
    return this.idempotent(input.projectName, "update_specification", input.idempotencyKey, payload, async (client, project) => {
      await assertCurrentRequirementApproval(client, project.project_id, input.changeId);
      const { rows } = await client.query<SpecificationRow>(
        `SELECT specification_id, spec_key, title, status, text_markdown, current_version, metadata_json
         FROM spec.specification WHERE project_id = $1 AND change_id = $2 AND specification_id = $3 FOR UPDATE`,
        [project.project_id, input.changeId, input.specificationId],
      );
      const previous = rows[0];
      if (!previous) throw new Error("SPECIFICATION_NOT_FOUND: la SPEC no existe en el cambio.");
      if (previous.current_version !== input.expectedVersion) throw new Error("VERSION_CONFLICT: la SPEC cambió desde su lectura.");
      const requirementIds = Array.isArray(previous.metadata_json.requirement_ids)
        ? previous.metadata_json.requirement_ids.map(String) : [];
      const metadata = { ...input.metadata, requirement_ids: requirementIds };
      validateExecutionMetadata(metadata);
      const version = previous.current_version + 1;
      const { rows: updated } = await client.query<SpecificationRow>(
        `UPDATE spec.specification SET status = 'draft', text_markdown = $4,
             metadata_json = $5::jsonb, current_version = $6
         WHERE project_id = $1 AND change_id = $2 AND specification_id = $3
         RETURNING specification_id, spec_key, title, status, text_markdown, current_version, metadata_json`,
        [project.project_id, input.changeId, input.specificationId, input.textMarkdown, JSON.stringify(metadata), version],
      );
      const specification = updated[0];
      if (!specification) throw new Error("PostgreSQL no devolvió la SPEC revisada.");
      return artifactResponse(project.project_id, input.changeId, specification.specification_id,
        "specification", specification.current_version, {
          specification_id: specification.specification_id,
          spec_key: specification.spec_key,
          title: specification.title,
          status: specification.status,
          current_version: specification.current_version,
          requirement_ids: requirementIds,
        }, "Specification updated");
    });
  }

  async createTaskPlan(input: {
    projectName: string;
    changeId: string;
    specificationId: string;
    planKey: string;
    title: string;
    objective: string;
    idempotencyKey: string;
  }): Promise<Record<string, unknown>> {
    const payload = {
      project_name: input.projectName,
      change_id: input.changeId,
      specification_id: input.specificationId,
      plan_key: input.planKey,
      title: input.title,
      objective: input.objective,
      status: "draft",
      idempotency_key: input.idempotencyKey,
    };
    return this.idempotent(input.projectName, "create_task_plan", input.idempotencyKey, payload, async (client, project) => {
      await assertCurrentRequirementApproval(client, project.project_id, input.changeId);
      const { rows: specs } = await client.query<{ status: string }>(
        `SELECT status FROM spec.specification
         WHERE project_id = $1 AND change_id = $2 AND specification_id = $3 FOR UPDATE`,
        [project.project_id, input.changeId, input.specificationId],
      );
      if (specs[0]?.status !== "approved") throw new Error("TASK_CONTRACT_INCOMPLETE: la SPEC debe estar aprobada.");
      const existing = await client.query(
        `SELECT task_plan_id FROM tasks.task_plan
         WHERE project_id = $1 AND change_id = $2 AND specification_id = $3 AND status <> 'superseded'
         LIMIT 1`, [project.project_id, input.changeId, input.specificationId],
      );
      if (existing.rowCount) throw new Error("TASK_CONTRACT_INCOMPLETE: reutiliza el task plan vigente.");
      const { rows } = await client.query<TaskPlanRow>(
        `INSERT INTO tasks.task_plan(
           project_id, change_id, specification_id, plan_key, title, objective, status,
           current_version, metadata_json
         ) VALUES ($1, $2, $3, $4, $5, $6, 'draft', 1, '{}'::jsonb)
         RETURNING task_plan_id, plan_key, title, objective, status, current_version, metadata_json`,
        [project.project_id, input.changeId, input.specificationId, input.planKey, input.title, input.objective],
      );
      const plan = rows[0];
      if (!plan) throw new Error("PostgreSQL no devolvió el task plan.");
      return artifactResponse(project.project_id, input.changeId, plan.task_plan_id,
        "task_plan", plan.current_version, {
          task_plan_id: plan.task_plan_id,
          plan_key: plan.plan_key,
          title: plan.title,
          objective: plan.objective,
          status: plan.status,
          current_version: plan.current_version,
        }, "Task plan created");
    });
  }

  async approveSpecification(input: {
    projectName: string;
    changeId: string;
    specificationId: string;
    expectedVersion: number;
    idempotencyKey: string;
  }): Promise<Record<string, unknown>> {
    const payload = {
      project_name: input.projectName,
      change_id: input.changeId,
      specification_id: input.specificationId,
      expected_version: input.expectedVersion,
      idempotency_key: input.idempotencyKey,
    };
    return this.idempotent(input.projectName, "approve_specification", input.idempotencyKey, payload, async (client, project) => {
      await assertCurrentRequirementApproval(client, project.project_id, input.changeId);
      const { rows } = await client.query<SpecificationRow>(
        `SELECT specification_id, spec_key, title, status, text_markdown, current_version, metadata_json
         FROM spec.specification WHERE project_id = $1 AND change_id = $2 AND specification_id = $3 FOR UPDATE`,
        [project.project_id, input.changeId, input.specificationId],
      );
      const specification = rows[0];
      if (!specification) throw new Error("SPECIFICATION_NOT_FOUND: la SPEC no existe en el cambio.");
      if (specification.current_version !== input.expectedVersion) throw new Error("VERSION_CONFLICT: la SPEC cambió desde su lectura.");
      validateExecutionMetadata(specification.metadata_json);
      const requirementIds = Array.isArray(specification.metadata_json.requirement_ids)
        ? specification.metadata_json.requirement_ids.map(String) : [];
      const existing = await client.query(
        `SELECT requirement_id FROM spec.requirement
         WHERE project_id = $1 AND change_id = $2 AND requirement_id = ANY($3::uuid[])`,
        [project.project_id, input.changeId, requirementIds],
      );
      if (existing.rowCount !== requirementIds.length || !requirementIds.length) throw new Error("REQUIREMENT_NOT_FOUND: la SPEC perdió sus requisitos.");
      const questions = await client.query(
        `SELECT 1 FROM spec.open_question WHERE project_id = $1 AND change_id = $2 AND status = 'open' LIMIT 1`,
        [project.project_id, input.changeId],
      );
      if (questions.rowCount) throw new Error("OPEN_BLOCKING_QUESTIONS: quedan preguntas abiertas.");
      const version = specification.current_version + 1;
      await client.query(
        `UPDATE spec.specification SET status = 'approved', current_version = $4, approved_at = now()
         WHERE project_id = $1 AND change_id = $2 AND specification_id = $3`,
        [project.project_id, input.changeId, input.specificationId, version],
      );
      return artifactResponse(project.project_id, input.changeId, specification.specification_id,
        "specification", version, {
          specification_id: specification.specification_id,
          spec_key: specification.spec_key,
          title: specification.title,
          status: "approved",
          current_version: version,
          requirement_ids: requirementIds,
        }, "Specification approved");
    });
  }

  async approveTaskPlan(input: {
    projectName: string;
    changeId: string;
    taskPlanId: string;
    expectedVersion: number;
    idempotencyKey: string;
  }): Promise<Record<string, unknown>> {
    const payload = {
      project_name: input.projectName,
      change_id: input.changeId,
      task_plan_id: input.taskPlanId,
      expected_version: input.expectedVersion,
      idempotency_key: input.idempotencyKey,
    };
    return this.idempotent(input.projectName, "approve_task_plan", input.idempotencyKey, payload, async (client, project) => {
      await assertCurrentRequirementApproval(client, project.project_id, input.changeId);
      const { rows } = await client.query<TaskPlanRow & { specification_id: string }>(
        `SELECT task_plan_id, specification_id, plan_key, title, objective, status, current_version, metadata_json
         FROM tasks.task_plan WHERE project_id = $1 AND change_id = $2 AND task_plan_id = $3 FOR UPDATE`,
        [project.project_id, input.changeId, input.taskPlanId],
      );
      const plan = rows[0];
      if (!plan) throw new Error("TASK_PLAN_NOT_FOUND: el task plan no existe.");
      const spec = await client.query<{ status: string }>(
        "SELECT status FROM spec.specification WHERE project_id = $1 AND change_id = $2 AND specification_id = $3",
        [project.project_id, input.changeId, plan.specification_id],
      );
      if (spec.rows[0]?.status !== "approved") throw new Error("SPECIFICATION_NOT_APPROVED: aprueba primero la SPEC.");
      if (plan.current_version !== input.expectedVersion) throw new Error("VERSION_CONFLICT: el task plan cambió desde su lectura.");
      const version = plan.status === "approved" ? plan.current_version : plan.current_version + 1;
      if (version !== plan.current_version) {
        await client.query(
          "UPDATE tasks.task_plan SET status = 'approved', current_version = $4 WHERE project_id = $1 AND change_id = $2 AND task_plan_id = $3",
          [project.project_id, input.changeId, input.taskPlanId, version],
        );
      }
      return artifactResponse(project.project_id, input.changeId, plan.task_plan_id,
        "task_plan", version, {
          task_plan_id: plan.task_plan_id,
          plan_key: plan.plan_key,
          title: plan.title,
          status: "approved",
          current_version: version,
        }, "Task plan approved", ["specification->task_plan"]);
    });
  }

}
