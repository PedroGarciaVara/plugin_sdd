import { createHash, randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { assertCurrentRequirementApproval, canonicalJson, PostgresRepositorySupport } from "./postgres-repository-support.js";

type TaskRow = {
  task_id: string; project_id: string; change_id: string; specification_id: string;
  status: string; acceptance_checks: string[]; title: string; objective: string;
  input_artifacts: unknown[]; expected_outputs: unknown[]; in_scope: string[];
  out_of_scope: string[]; traceability: unknown[]; required_skills: string[];
  implementation_notes: string | null; failure_handling: unknown[]; code_examples: unknown[];
};
type RevisionRow = {
  test_id: string; task_id: string; test_key: string; test_revision_id: string;
  revision: number; digest: string; content: Record<string, unknown>;
};

const CONTRACT_KEYS = [
  "title", "objective", "input_artifacts", "expected_outputs", "in_scope", "out_of_scope",
  "acceptance_checks", "traceability", "required_skills", "implementation_notes",
  "failure_handling", "code_examples",
] as const;

export class PostgresTestCatalogRepository extends PostgresRepositorySupport {
  constructor(pool: Pool) { super(pool); }

  async listTaskTests(projectName: string, changeId: string, taskId: string) {
    const client = await this.pool.connect();
    try {
      const { rows: projects } = await client.query<{ project_id: string; status: string }>(
        "SELECT project_id, status FROM core.project WHERE name = $1", [projectName],
      );
      const project = projects[0];
      if (!project || project.status !== "active") throw new Error("El proyecto no existe o no está activo.");
      const { rowCount } = await client.query(
        "SELECT 1 FROM tasks.task WHERE project_id = $1 AND change_id = $2 AND task_id = $3",
        [project.project_id, changeId, taskId],
      );
      if (rowCount !== 1) throw new Error("Task not found in project/change scope");
      const { rows } = await client.query<RevisionRow>(
        `SELECT d.test_id, d.task_id, d.test_key, r.test_revision_id, r.revision, r.digest, r.content
         FROM verify.test_definition d JOIN verify.test_revision r USING (test_id)
         WHERE d.task_id = $1 ORDER BY d.test_key, r.revision`, [taskId],
      );
      return { ok: true, project_id: project.project_id, change_id: changeId,
        relations: [], error_code: null, message: "Task tests listed", blockers: [],
        recommended_next_tool: null, metadata: { tests: rows.map(testView) } };
    } finally { client.release(); }
  }

  async proposeTaskTest(input: {
    projectName: string; changeId: string; taskId: string; testKey: string;
    expectedRevision: number; idempotencyKey: string; definition: Record<string, unknown>;
  }) {
    const client = await this.pool.connect();
    try {
      const testKey = text(input.testKey, "test_key");
      const requestKey = text(input.idempotencyKey, "request_key");
      if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 0) {
        throw new Error("expected_revision must be a nonnegative integer");
      }
      await client.query("BEGIN");
      await client.query("SET LOCAL TIME ZONE 'UTC'");
      const { rows: projects } = await client.query<{ project_id: string; status: string }>(
        "SELECT project_id, status FROM core.project WHERE name = $1 FOR UPDATE", [input.projectName],
      );
      const project = projects[0];
      if (!project || project.status !== "active") throw new Error("El proyecto no existe o no está activo.");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))",
        [`${project.project_id}:propose_task_test`, input.idempotencyKey]);
      await client.query(
        `SELECT change_id FROM core.change WHERE project_id = $1 AND change_id = $2 FOR UPDATE`,
        [project.project_id, input.changeId],
      );
      await assertCurrentRequirementApproval(client, project.project_id, input.changeId);
      const taskResult = await client.query<TaskRow>(
        `SELECT task_id, project_id, change_id, specification_id, status, acceptance_checks,
                title, objective, input_artifacts, expected_outputs, in_scope, out_of_scope,
                traceability, required_skills, implementation_notes, failure_handling, code_examples
         FROM tasks.task WHERE project_id = $1 AND change_id = $2 AND task_id = $3 FOR UPDATE`,
        [project.project_id, input.changeId, input.taskId],
      );
      const task = taskResult.rows[0];
      if (!task) throw new Error("Task not found in project/change scope");
      const specResult = await client.query<{ snapshot: Record<string, unknown>; status: string; metadata_json: Record<string, unknown> }>(
        "SELECT to_jsonb(s) AS snapshot, status, metadata_json FROM spec.specification s WHERE specification_id = $1 AND project_id = $2 AND change_id = $3",
        [task.specification_id, project.project_id, input.changeId],
      );
      const spec = specResult.rows[0];
      if (!spec || spec.status !== "approved") throw new Error("Test preparation requires an approved specification");
      if (executionContract(spec.metadata_json).task_tests_only === true
        && input.definition.execution_stage === "final") {
        throw new Error("TASK_TESTS_ONLY: approved specification forbids final/cross-task tests.");
      }
      const content = normalizeDefinition(input.definition);
      if (content.acceptance_checks.some((check) => !task.acceptance_checks.includes(check))) {
        throw new Error("Test references unknown task acceptance checks");
      }
      for (const related of content.additional_task_ids) {
        if (related === task.task_id) throw new Error("Primary task cannot also be an additional task");
        const found = await client.query("SELECT 1 FROM tasks.task WHERE task_id = $1 AND project_id = $2 AND change_id = $3",
          [related, project.project_id, input.changeId]);
        if (found.rowCount !== 1) throw new Error("Task not found in project/change scope");
      }
      const specificationDigest = digest(spec.snapshot, false);
      const taskContract = Object.fromEntries(CONTRACT_KEYS.map((key) => [key, task[key]]));
      content.specification_id = task.specification_id;
      content.specification_digest = specificationDigest;
      content.specification_version = Number(spec.snapshot.current_version);
      content.task_contract_digest = digest(taskContract);
      const contentDigest = digest(content);

      const stableResult = await client.query<{ test_id: string }>(
        "SELECT test_id FROM verify.test_definition WHERE task_id = $1 AND test_key = $2 FOR UPDATE",
        [task.task_id, testKey],
      );
      const stable = stableResult.rows[0];
      if (stable) {
        const replayResult = await client.query<RevisionRow>(
          `SELECT d.test_id, d.task_id, d.test_key, r.test_revision_id, r.revision, r.digest, r.content
           FROM verify.test_definition d JOIN verify.test_revision r USING(test_id)
           WHERE d.test_id = $1 AND r.request_key = $2`, [stable.test_id, requestKey],
        );
        const replay = replayResult.rows[0];
        if (replay) {
          if (replay.digest !== contentDigest && digest(compatibleContent(replay.content)) !== contentDigest) {
            throw new Error("Idempotency conflict: request content changed");
          }
          await client.query("COMMIT");
          return responseEnvelope(project.project_id, input.changeId, testView(replay), "Test proposed; preparation has not been assessed");
        }
      }
      if (["in_progress", "pending_validation"].includes(task.status)) {
        throw new Error("Cannot change tests during implementation or validation");
      }
      const currentResult = stable ? await client.query<{ revision: number }>(
        "SELECT revision FROM verify.test_revision WHERE test_id = $1 ORDER BY revision DESC LIMIT 1", [stable.test_id],
      ) : { rows: [] as { revision: number }[] };
      const currentRevision = currentResult.rows[0]?.revision ?? 0;
      if (input.expectedRevision !== currentRevision) throw new Error("Test revision conflict");
      const testId = stable?.test_id ?? randomUUID();
      if (!stable) await client.query(
        "INSERT INTO verify.test_definition(test_id, task_id, test_key) VALUES($1, $2, $3)",
        [testId, task.task_id, testKey],
      );
      const revisionResult = await client.query<RevisionRow>(
        `INSERT INTO verify.test_revision(test_revision_id, test_id, revision, request_key, content, digest)
         VALUES($1, $2, $3, $4, $5::jsonb, $6)
         RETURNING test_id, test_revision_id, revision, digest, content`,
        [randomUUID(), testId, currentRevision + 1, requestKey, JSON.stringify(content), contentDigest],
      );
      const result = { ...revisionResult.rows[0]!, task_id: task.task_id, test_key: testKey };
      await client.query("COMMIT");
      return responseEnvelope(project.project_id, input.changeId, testView(result), "Test proposed; preparation has not been assessed");
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch { /* Preserve original failure. */ }
      throw error;
    } finally { client.release(); }
  }
}

function responseEnvelope(projectId: string, changeId: string, test: Record<string, unknown>, message: string) {
  return { ok: true, project_id: projectId, change_id: changeId, current_version: test.revision,
    relations: [], error_code: null, message, blockers: [], recommended_next_tool: null, metadata: test };
}

function testView(row: RevisionRow): Record<string, unknown> {
  return { task_id: row.task_id, test_key: row.test_key, test_id: row.test_id,
    test_revision_id: row.test_revision_id, revision: row.revision, digest: row.digest,
    definition: row.content, readiness: "not_assessed" };
}

function normalizeDefinition(value: Record<string, unknown>): Record<string, unknown> & { acceptance_checks: string[]; additional_task_ids: string[] } {
  const allowed = new Set(["description", "mode", "expected_result", "acceptance_checks", "required", "procedure", "automation_exception", "additional_task_ids", "execution_stage", "runner"]);
  if (Object.keys(value).some((key) => !allowed.has(key))) throw new Error("Unknown test definition fields");
  const mode = value.mode;
  if (mode !== "script" && mode !== "agent_review") throw new Error("mode must be script or agent_review");
  let runner = value.runner;
  if (mode === "script") { runner ??= "python_unittest"; if (runner !== "python_unittest" && runner !== "playwright_html") throw new Error("script runner must be python_unittest or playwright_html"); }
  else if (runner !== undefined && runner !== null) throw new Error("agent_review does not support an executable runner");
  const checks = textList(value.acceptance_checks, "acceptance check");
  if (!checks.length || checks.length > 100) throw new Error("acceptance_checks must identify task acceptance checks");
  const procedure = textList(value.procedure, "procedure step", false);
  if (!procedure.length || procedure.length > 100) throw new Error("procedure must describe executable or review steps");
  const stage = value.execution_stage ?? "task";
  if (stage !== "task" && stage !== "final") throw new Error("execution_stage must be task or final");
  const additional = Array.isArray(value.additional_task_ids) ? [...new Set(value.additional_task_ids.map(uuidText))].sort() : [];
  if (!Array.isArray(value.additional_task_ids ?? [] ) || additional.length > 100) throw new Error("additional_task_ids must be a bounded list");
  if (stage === "task" && additional.length) throw new Error("Cross-task tests must use execution_stage final");
  if (stage === "final" && !additional.length) throw new Error("Final integration tests must identify additional_task_ids");
  const required = value.required ?? true;
  if (typeof required !== "boolean") throw new Error("required must be boolean");
  const exception = mode === "agent_review" ? text(value.automation_exception, "automation_exception") : null;
  if (mode === "script" && value.automation_exception != null) throw new Error("script cases do not have an automation exception");
  return { description: text(value.description, "description"), mode, execution_stage: stage,
    expected_result: text(value.expected_result, "expected_result"), acceptance_checks: checks,
    required, procedure, automation_exception: exception, additional_task_ids: additional,
    ...(mode === "script" ? { runner } : {}) };
}

function textList(value: unknown, label: string, sort = true): string[] {
  if (!Array.isArray(value)) throw new Error(`${label} must be a list`);
  const items = value.map((item) => text(item, label));
  return sort ? [...new Set(items)].sort() : items;
}
function text(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim() || value.length > 16000) throw new Error(`${label} must be nonempty text (max 16000 characters)`);
  return value.trim();
}
function uuidText(value: unknown): string {
  if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) throw new Error("additional_task_ids must contain UUIDs");
  return value.toLowerCase();
}
function executionContract(metadata: Record<string, unknown>): Record<string, unknown> {
  return metadata.execution_contract && typeof metadata.execution_contract === "object" && !Array.isArray(metadata.execution_contract)
    ? metadata.execution_contract as Record<string, unknown> : {};
}
function compatibleContent(content: Record<string, unknown>): Record<string, unknown> {
  const normalized: Record<string, unknown> = { ...content, execution_stage: content.execution_stage ?? "task" };
  if (normalized.mode === "script") normalized.runner ??= "python_unittest";
  return normalized;
}
function digest(value: unknown, ensureAscii = true): string {
  return createHash("sha256").update(ensureAscii ? canonicalJson(value) : canonical(value, false)).digest("hex");
}
function canonical(value: unknown, ensureAscii: boolean): string {
  if (Array.isArray(value)) return `[${value.map((item) => canonical(item, ensureAscii)).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, item]) => `${quote(key, ensureAscii)}:${canonical(item, ensureAscii)}`).join(",")}}`;
  if (typeof value === "string") return quote(value, ensureAscii);
  return JSON.stringify(value);
}
function quote(value: string, ensureAscii: boolean): string {
  const json = JSON.stringify(value);
  return ensureAscii ? json.replace(/[\u007f-\uffff]/g, (character) =>
    `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`) : json;
}
