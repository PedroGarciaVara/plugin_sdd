import { Pool, type PoolClient } from "pg";
import type { ProjectMcpIdentity } from "../ports/traceability.js";

type ProjectRow = {
  project_id: string;
  name: string;
  local_path: string;
  status: string;
};

export type RegisteredInternalProject = ProjectMcpIdentity & {
  name: string;
  localPath: string;
};

export class PostgresProjectRepository {
  private readonly pool: Pool;

  constructor(databaseUrl?: string) {
    if (!databaseUrl) {
      throw new Error("Configura DATABASE_URL para usar el dominio MCP-SDD interno.");
    }
    this.pool = new Pool({ connectionString: postgresConnectionString(databaseUrl), max: 4 });
  }

  async health(): Promise<{ healthy: boolean; project: string | null; tools: string[]; detail: string }> {
    try {
      await this.pool.query("SELECT 1 FROM core.project LIMIT 1");
      return {
        healthy: true,
        project: null,
        tools: [
          "register_project", "archive_project", "create_change", "create_requirement",
          "create_specification", "update_specification", "approve_specification",
          "create_task_plan", "approve_task_plan", "create_task", "get_change_context",
        ],
        detail: "PostgreSQL y repositorios internos MCP-SDD disponibles.",
      };
    } catch (error) {
      return {
        healthy: false,
        project: null,
        tools: [],
        detail: error instanceof Error ? error.message : "PostgreSQL no disponible.",
      };
    }
  }

  async register(name: string, localPath: string, repositoryUrl: string): Promise<RegisteredInternalProject> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await lockProjectIdentity(client, name, localPath);
      const { rows } = await client.query<ProjectRow>(
        `SELECT project_id, name, local_path, status
         FROM core.project
         WHERE name = $1 OR local_path = $2
         ORDER BY created_at, project_id
         FOR UPDATE`,
        [name, localPath],
      );
      if (rows.length > 1) {
        throw new Error("Nombre y ruta local identifican proyectos distintos en MCP-SDD.");
      }
      let project = rows[0];
      if (!project) {
        const inserted = await client.query<ProjectRow>(
          `INSERT INTO core.project(name, local_path, gitlab_repository_url, status)
           VALUES ($1, $2, $3, 'active')
           RETURNING project_id, name, local_path, status`,
          [name, localPath, repositoryUrl],
        );
        project = inserted.rows[0];
        if (!project) throw new Error("PostgreSQL no devolvió el proyecto creado.");
        await client.query(
          `INSERT INTO core.audit_log(tool, project_id, result, payload_json)
           VALUES ('register_project', $1, 'success', '{}'::jsonb)`,
          [project.project_id],
        );
      }
      await client.query("COMMIT");
      return {
        projectId: project.project_id,
        status: project.status,
        version: 1,
        name: project.name,
        localPath: project.local_path,
      };
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

async function lockProjectIdentity(client: PoolClient, name: string, localPath: string): Promise<void> {
  await client.query(
    "SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))",
    [name, localPath],
  );
}

async function rollback(client: PoolClient): Promise<void> {
  try {
    await client.query("ROLLBACK");
  } catch {
    // Keep the original persistence error.
  }
}

function postgresConnectionString(databaseUrl: string): string {
  return databaseUrl.replace(/^postgresql\+psycopg:/i, "postgresql:");
}
