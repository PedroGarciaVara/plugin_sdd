import type { DatabaseSync } from "node:sqlite";
import type { AgentSession } from "@sdd-v4/domain";

export class AgentSessionRepository {
  constructor(private readonly database: DatabaseSync) {}

  list(requirementId?: string): AgentSession[] {
    const statement = requirementId
      ? this.database.prepare("SELECT payload FROM agent_sessions WHERE requirement_id = ? ORDER BY rowid")
      : this.database.prepare("SELECT payload FROM agent_sessions ORDER BY rowid");
    const rows = (requirementId ? statement.all(requirementId) : statement.all()) as Array<{ payload: string }>;
    return rows.map((row) => JSON.parse(row.payload) as AgentSession);
  }

  get(id: string): AgentSession | undefined {
    const row = this.database.prepare("SELECT payload FROM agent_sessions WHERE id = ?").get(id) as
      | { payload: string }
      | undefined;
    return row ? JSON.parse(row.payload) as AgentSession : undefined;
  }

  save(session: AgentSession): AgentSession {
    this.database.prepare(`
      INSERT INTO agent_sessions (id, project_id, requirement_id, payload) VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        project_id = excluded.project_id,
        requirement_id = excluded.requirement_id,
        payload = excluded.payload
    `).run(session.id, session.projectId, session.requirementId, JSON.stringify(session));
    return session;
  }
}
