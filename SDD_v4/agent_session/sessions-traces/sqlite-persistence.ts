import type { DatabaseSync } from "node:sqlite";
import { AgentProfileRepository } from "../profiles/sqlite-repository.js";
import { AgentSessionRepository } from "./sqlite-repository.js";

export interface AgentPersistenceHost {
  readonly agents: AgentSqlitePersistence;
  addAudit(eventType: string, message: string): void;
}

export class AgentSqlitePersistence {
  readonly profiles: AgentProfileRepository;
  readonly sessions: AgentSessionRepository;

  constructor(database: DatabaseSync) {
    database.exec(`
      CREATE TABLE IF NOT EXISTS agent_profiles (
        id TEXT PRIMARY KEY,
        payload TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS agent_sessions (
        id TEXT PRIMARY KEY,
        project_id TEXT,
        requirement_id TEXT,
        payload TEXT NOT NULL
      );
    `);
    this.profiles = new AgentProfileRepository(database);
    this.sessions = new AgentSessionRepository(database);
  }
}
