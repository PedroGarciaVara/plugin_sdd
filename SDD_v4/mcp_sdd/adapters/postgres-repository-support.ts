import { createHash } from "node:crypto";
import { Pool, type PoolClient } from "pg";

type StoredResponse = { payload_hash: string; response_envelope: Record<string, unknown> };
export type ProjectRow = { project_id: string; status: string };
export const PHASES = ["init", "explore", "propose", "spec", "design", "tasks", "apply", "verify", "archive"];

export abstract class PostgresRepositorySupport {
  protected constructor(protected readonly pool: Pool) {}

  protected async idempotent(
    projectName: string,
    tool: string,
    key: string,
    payload: Record<string, unknown>,
    operation: (client: PoolClient, project: ProjectRow) => Promise<Record<string, unknown>>,
  ): Promise<Record<string, unknown>> {
    if (!key.trim()) throw new Error(`${tool}: idempotency_key es obligatorio.`);
    const normalized = { ...payload, idempotency_key: key };
    const payloadHash = createHash("sha256").update(canonicalJson(normalized)).digest("hex");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query<ProjectRow>(
        "SELECT project_id, status FROM core.project WHERE name = $1 FOR UPDATE", [projectName],
      );
      const project = rows[0];
      if (!project) throw new Error("El proyecto no existe en MCP-SDD.");
      if (project.status !== "active") throw new Error("El proyecto no está activo en MCP-SDD.");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))", [`${project.project_id}:${tool}`, key]);
      const replay = await client.query<StoredResponse>(
        `SELECT payload_hash, response_envelope FROM core.idempotency_record
         WHERE project_id = $1 AND tool_name = $2 AND idempotency_key = $3 FOR UPDATE`,
        [project.project_id, tool, key],
      );
      const stored = replay.rows[0];
      if (stored) {
        if (stored.payload_hash !== payloadHash) throw new Error("IDEMPOTENCY_CONFLICT: la clave se reutilizó con otro payload.");
        await client.query("COMMIT");
        return stored.response_envelope;
      }
      const response = await operation(client, project);
      await client.query(
        `INSERT INTO core.idempotency_record(project_id, tool_name, idempotency_key, payload_hash, payload_json, response_envelope)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb)`,
        [project.project_id, tool, key, payloadHash, JSON.stringify(normalized), JSON.stringify(response)],
      );
      await client.query("COMMIT");
      return response;
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
  }
}

export async function audit(client: PoolClient, tool: string, projectId: string, changeId: string): Promise<void> {
  await client.query(
    `INSERT INTO core.audit_log(tool, project_id, change_id, result, payload_json)
     VALUES ($1, $2, $3, 'success', '{}'::jsonb)`, [tool, projectId, changeId],
  );
}

export async function assertCurrentRequirementApproval(client: PoolClient, projectId: string, changeId: string): Promise<void> {
  const change = await client.query(
    "SELECT change_id FROM core.change WHERE project_id = $1 AND change_id = $2 FOR UPDATE", [projectId, changeId],
  );
  if (change.rowCount !== 1) throw new Error("CHANGE_NOT_FOUND: el cambio no existe en el proyecto.");
  const requirements = await client.query<{ requirement_id: string; current_version: number }>(
    `SELECT requirement_id, current_version FROM spec.requirement
     WHERE project_id = $1 AND change_id = $2 ORDER BY requirement_id`, [projectId, changeId],
  );
  const current = Object.fromEntries(requirements.rows.map((row) => [row.requirement_id, row.current_version]));
  const { rows } = await client.query<{ result: string; artifact_versions_json: Record<string, number> }>(
    `SELECT result, artifact_versions_json FROM core.human_validation_event
     WHERE project_id = $1 AND change_id = $2 AND phase = 'requirements'
       AND tool = 'host.approve_requirements'
     ORDER BY created_at DESC, human_validation_event_id DESC LIMIT 1`, [projectId, changeId],
  );
  const approval = rows[0];
  if (!Object.keys(current).length || !approval || approval.result !== "approved"
    || canonicalJson(approval.artifact_versions_json) !== canonicalJson(current)) {
    throw new Error("HUMAN_VALIDATION_REQUIRED: aprobación vigente de todos los requisitos obligatoria.");
  }
}

export function artifactResponse(
  projectId: string,
  changeId: string,
  artifactId: string,
  artifactType: string,
  version: number,
  metadata: Record<string, unknown>,
  message: string,
  relations: string[] = [],
): Record<string, unknown> {
  return {
    ok: true, project_id: projectId, change_id: changeId,
    artifacts: [{ artifact_id: artifactId, artifact_type: artifactType, current_version: version }],
    current_version: version, relations, error_code: null, message, blockers: [],
    recommended_next_tool: null, metadata,
  };
}

export function validateExecutionMetadata(metadata: Record<string, unknown>): void {
  const contract = metadata.execution_contract;
  if (contract === undefined) return;
  if (!contract || typeof contract !== "object" || Array.isArray(contract)) throw new Error("execution_contract debe ser un objeto.");
  const value = contract as Record<string, unknown>;
  if (value.expected_task_count !== undefined
    && (!Number.isInteger(value.expected_task_count) || Number(value.expected_task_count) < 1)) {
    throw new Error("expected_task_count debe ser un entero positivo.");
  }
  if (value.expected_final_test_count !== undefined
    && (!Number.isInteger(value.expected_final_test_count)
      || Number(value.expected_final_test_count) < 0 || Number(value.expected_final_test_count) > 100)) {
    throw new Error("expected_final_test_count debe estar entre 0 y 100.");
  }
  if (value.task_tests_only !== undefined && typeof value.task_tests_only !== "boolean") throw new Error("task_tests_only debe ser booleano.");
  if (Number(value.expected_final_test_count) > 0 && value.task_tests_only === true) throw new Error("El contrato de tests es contradictorio.");
  if (value.tasks_independent !== undefined && typeof value.tasks_independent !== "boolean") throw new Error("tasks_independent debe ser booleano.");
}

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
  }
  if (typeof value === "string") {
    return JSON.stringify(value).replace(/[\u007f-\uffff]/g, (character) =>
      `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`
    );
  }
  return JSON.stringify(value);
}

async function rollback(client: PoolClient): Promise<void> {
  try { await client.query("ROLLBACK"); } catch { /* Preserve the original failure. */ }
}

export function postgresConnectionString(databaseUrl: string): string {
  return databaseUrl.replace(/^postgresql\+psycopg:/i, "postgresql:");
}
