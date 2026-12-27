import type { DatabaseSync } from "node:sqlite";
import type { AgentProfile } from "@sdd-v4/domain";

export class AgentProfileRepository {
  constructor(private readonly database: DatabaseSync) {}

  list(): AgentProfile[] {
    const rows = this.database
      .prepare("SELECT payload FROM agent_profiles ORDER BY rowid")
      .all() as Array<{ payload: string }>;
    return rows.map((row) => JSON.parse(row.payload) as AgentProfile);
  }

  save(profile: AgentProfile): AgentProfile {
    this.database.prepare(`
      INSERT INTO agent_profiles (id, payload) VALUES (?, ?)
      ON CONFLICT(id) DO UPDATE SET payload = excluded.payload
    `).run(profile.id, JSON.stringify(profile));
    return profile;
  }
}
