import { randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import { postgresConnectionString } from "./postgres-repository-support.js";

type RequirementVersion = { requirement_id: string; requirement_key: string; title: string; description: string; current_version: number };
type ApprovalRow = { human_validation_event_id: string; result: string; artifact_versions_json: Record<string, number> };

export class PostgresRequirementApprovalRepository {
  private readonly pool: Pool;

  constructor(databaseUrl: string) {
    this.pool = new Pool({ connectionString: postgresConnectionString(databaseUrl), max: 1 });
  }

  async health(): Promise<{ user: string; database: string }> {
    const client = await this.pool.connect();
    try {
      const { rows } = await client.query("SELECT current_user AS user, current_database() AS database");
      await assertHostIdentity(client);
      return { user: String(rows[0]?.user), database: String(rows[0]?.database) };
    } finally { client.release(); }
  }

  async snapshot(projectName: string, changeId: string): Promise<{
    approval_status: "approved" | "pending";
    requirements: Array<{ requirement_id: string; requirement_key: string; title: string; description: string; version: number }>;
  }> {
    const client = await this.pool.connect();
    try {
      await assertHostIdentity(client);
      const { projectId } = await resolveChange(client, projectName, changeId);
      const requirements = await client.query<RequirementVersion>(
        `SELECT requirement_id, requirement_key, title, description, current_version
         FROM spec.requirement WHERE project_id = $1 AND change_id = $2 ORDER BY requirement_key`, [projectId, changeId],
      );
      const versions = Object.fromEntries(requirements.rows.map((item) => [item.requirement_id, item.current_version]));
      const { rows } = await client.query<ApprovalRow>(
        `SELECT human_validation_event_id, result, artifact_versions_json
         FROM core.human_validation_event WHERE project_id = $1 AND change_id = $2
           AND phase = 'requirements' AND tool = 'host.approve_requirements'
         ORDER BY created_at DESC, human_validation_event_id DESC LIMIT 1`, [projectId, changeId],
      );
      const event = rows[0];
      const approved = Object.keys(versions).length > 0 && event?.result === "approved"
        && sameVersions(event.artifact_versions_json, versions);
      return {
        approval_status: approved ? "approved" : "pending",
        requirements: requirements.rows.map((item) => ({
          requirement_id: item.requirement_id,
          requirement_key: item.requirement_key,
          title: item.title,
          description: item.description,
          version: item.current_version,
        })),
      };
    } finally { client.release(); }
  }

  async approve(projectName: string, changeId: string, expectedVersions: Record<string, number>): Promise<{ event_id: string }> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await assertHostIdentity(client);
      const { projectId } = await resolveChange(client, projectName, changeId, true);
      const requirements = await client.query<{ requirement_id: string; current_version: number }>(
        `SELECT requirement_id, current_version FROM spec.requirement
         WHERE project_id = $1 AND change_id = $2 ORDER BY requirement_id`, [projectId, changeId],
      );
      const current = Object.fromEntries(requirements.rows.map((item) => [item.requirement_id, item.current_version]));
      if (!Object.keys(current).length || !sameVersions(expectedVersions, current)) {
        throw new Error("VERSION_CONFLICT: la revisión humana ya no coincide con los requisitos actuales.");
      }
      const eventId = randomUUID();
      await client.query(
        `INSERT INTO core.human_validation_event(
           human_validation_event_id, tool, project_id, change_id, phase, artifact_ids_json,
           artifact_versions_json, actor_logical, result
         ) VALUES ($1, 'host.approve_requirements', $2, $3, 'requirements', $4::jsonb, $5::jsonb,
                   'local:sdd-v4', 'approved')`,
        [eventId, projectId, changeId, JSON.stringify(Object.keys(current).sort()), JSON.stringify(current)],
      );
      await client.query("COMMIT");
      return { event_id: eventId };
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch { /* Preserve original error. */ }
      throw error;
    } finally { client.release(); }
  }

  async archiveProject(projectId: string, projectName: string, localPath: string): Promise<{ archived: boolean; reason?: string }> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await assertHostIdentity(client);
      const { rows } = await client.query<{ project_id: string; status: string }>(
        `SELECT project_id, status FROM core.project
         WHERE project_id = $1 AND name = $2 AND local_path = $3 FOR UPDATE`,
        [projectId, projectName, localPath],
      );
      const project = rows[0];
      if (!project || !["active", "archived"].includes(project.status)) {
        await client.query("COMMIT");
        return { archived: false, reason: "identity" };
      }
      if (project.status === "archived") {
        await client.query("COMMIT");
        return { archived: true };
      }
      const changes = await client.query<{ status: string }>(
        "SELECT status FROM core.change WHERE project_id = $1 FOR UPDATE", [projectId],
      );
      if (changes.rows.some((change) => !["completed", "archived"].includes(change.status))) {
        await client.query("COMMIT");
        return { archived: false, reason: "open_changes" };
      }
      await client.query("UPDATE core.project SET status = 'archived', updated_at = now() WHERE project_id = $1", [projectId]);
      await client.query(
        `INSERT INTO core.audit_log(tool, project_id, result, payload_json)
         VALUES ('archive_project', $1, 'success', '{"actor":"local:sdd-v4"}'::jsonb)`, [projectId],
      );
      await client.query("COMMIT");
      return { archived: true };
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch { /* Preserve original error. */ }
      throw error;
    } finally { client.release(); }
  }

  close(): Promise<void> { return this.pool.end(); }
}

async function assertHostIdentity(client: Pick<PoolClient, "query">): Promise<void> {
  const { rows } = await client.query("SELECT current_user AS user, current_database() AS database");
  if (rows[0]?.user !== "mcp_sdd_host" || rows[0]?.database !== "mcp_sdd") {
    throw new Error("La conexión host debe usar el rol mcp_sdd_host sobre la base mcp_sdd.");
  }
}

async function resolveChange(
  client: { query: (query: string, values: unknown[]) => Promise<{ rows: Array<{ project_id: string; status: string }> }> },
  projectName: string,
  changeId: string,
  lock = false,
): Promise<{ projectId: string }> {
  const { rows } = await client.query(
    `SELECT p.project_id, p.status FROM core.project p JOIN core.change c ON c.project_id = p.project_id
     WHERE p.name = $1 AND c.change_id = $2${lock ? " FOR UPDATE OF p, c" : ""}`,
    [projectName, changeId],
  );
  if (!rows[0]) throw new Error("CHANGE_NOT_FOUND: el cambio no pertenece al proyecto indicado.");
  if (rows[0].status !== "active") throw new Error("El proyecto no está activo.");
  return { projectId: rows[0].project_id };
}

function sameVersions(left: Record<string, number>, right: Record<string, number>): boolean {
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length
    && keys.every((key) => Object.hasOwn(right, key) && left[key] === right[key]);
}
