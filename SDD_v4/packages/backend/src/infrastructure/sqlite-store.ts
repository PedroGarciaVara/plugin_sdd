import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type {
  CanvasItem,
  EventRecord,
  GraphState,
  Project,
  Requirement,
  RefinementHistory,
} from "@sdd-v4/domain";
import type { AgentProfile, AgentSession } from "@sdd-v4/domain";
import type { RequirementReviewState } from "@sdd-v4/domain/requirement-review";
import { AgentSqlitePersistence } from "../../../../agent_session/sessions-traces/sqlite-persistence.js";
import { buildLocalCanvas } from "../../../../flujo_SDD/application/canvas-projection.js";

const STORE_PROCESS_TOKEN = randomUUID();

export class SqliteStore {
  readonly database: DatabaseSync;
  readonly agents: AgentSqlitePersistence;

  constructor(filePath: string) {
    mkdirSync(dirname(filePath), { recursive: true });
    this.database = new DatabaseSync(filePath);
    this.database.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA busy_timeout = 5000;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        payload TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS requirements (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id),
        payload TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS refinement_history (
        requirement_id TEXT NOT NULL REFERENCES requirements(id) ON DELETE CASCADE,
        task_id TEXT NOT NULL,
        cycle INTEGER NOT NULL,
        payload TEXT NOT NULL,
        PRIMARY KEY(requirement_id, task_id, cycle)
      );
      CREATE TABLE IF NOT EXISTS checkpoints (
        requirement_id TEXT PRIMARY KEY REFERENCES requirements(id),
        state_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS requirement_reviews (
        thread_id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id),
        draft_id TEXT NOT NULL,
        draft_version INTEGER NOT NULL,
        payload TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        requirement_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        message TEXT NOT NULL,
        stage TEXT NOT NULL,
        at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_type TEXT NOT NULL,
        message TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS workflow_run_locks (
        thread_id TEXT PRIMARY KEY,
        owner_pid INTEGER NOT NULL,
        process_token TEXT NOT NULL,
        owner_token TEXT NOT NULL,
        acquired_at TEXT NOT NULL
      );
    `);
    this.agents = new AgentSqlitePersistence(this.database);
  }

  transaction<T>(operation: () => T): T {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const result = operation();
      this.database.exec("COMMIT");
      return result;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  acquireWorkflowRunLock(threadId: string, ownerToken: string): boolean {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const current = this.database.prepare(
        "SELECT owner_pid, process_token FROM workflow_run_locks WHERE thread_id = ?",
      ).get(threadId) as { owner_pid: number; process_token: string } | undefined;
      if (current && isWorkflowLockOwnerAlive(current.owner_pid, current.process_token)) {
        this.database.exec("COMMIT");
        return false;
      }
      if (current) this.database.prepare("DELETE FROM workflow_run_locks WHERE thread_id = ?").run(threadId);
      this.database.prepare(`INSERT INTO workflow_run_locks
        (thread_id, owner_pid, process_token, owner_token, acquired_at) VALUES (?, ?, ?, ?, ?)`)
        .run(threadId, process.pid, STORE_PROCESS_TOKEN, ownerToken, new Date().toISOString());
      this.database.exec("COMMIT");
      return true;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  releaseWorkflowRunLock(threadId: string, ownerToken: string): void {
    this.database.prepare(
      "DELETE FROM workflow_run_locks WHERE thread_id = ? AND owner_token = ? AND process_token = ?",
    ).run(threadId, ownerToken, STORE_PROCESS_TOKEN);
  }

  saveRequirementReview(state: RequirementReviewState): void {
    this.database.prepare(`INSERT INTO requirement_reviews(thread_id,project_id,draft_id,draft_version,payload,updated_at)
      VALUES(?,?,?,?,?,?) ON CONFLICT(thread_id) DO UPDATE SET draft_version=excluded.draft_version,payload=excluded.payload,updated_at=excluded.updated_at
      WHERE requirement_reviews.project_id=excluded.project_id AND requirement_reviews.draft_id=excluded.draft_id`).run(
      state.thread_id, state.project_id, state.draft_id, state.draft_version, JSON.stringify(state), new Date().toISOString());
  }

  getRequirementReview(threadId: string, projectId: string): RequirementReviewState | undefined {
    const row = this.database.prepare("SELECT payload FROM requirement_reviews WHERE thread_id=? AND project_id=?").get(threadId, projectId) as {payload:string}|undefined;
    return row ? JSON.parse(row.payload) as RequirementReviewState : undefined;
  }

  latestDraftReview(projectId: string, draftId: string): RequirementReviewState | undefined {
    const row = this.database.prepare(
      "SELECT payload FROM requirement_reviews WHERE project_id=? AND draft_id=? ORDER BY updated_at DESC,rowid DESC LIMIT 1",
    ).get(projectId,draftId) as {payload:string}|undefined;
    return row ? JSON.parse(row.payload) as RequirementReviewState : undefined;
  }

  listProjects(): Project[] {
    const rows = this.database.prepare("SELECT payload FROM projects ORDER BY rowid").all() as Array<{ payload: string }>;
    return rows.map((row) => JSON.parse(row.payload) as Project);
  }

  getProject(id: string): Project | undefined {
    const row = this.database.prepare("SELECT payload FROM projects WHERE id = ?").get(id) as
      | { payload: string }
      | undefined;
    return row ? JSON.parse(row.payload) as Project : undefined;
  }

  findProject(name: string, workspaceRoot: string): Project | undefined {
    return this.listProjects().find((project) => project.name === name && project.workspaceRoot === workspaceRoot);
  }

  saveProject(project: Project): void {
    this.database.prepare(`
      INSERT INTO projects (id, payload) VALUES (?, ?)
      ON CONFLICT(id) DO UPDATE SET payload = excluded.payload
    `).run(
      project.id,
      JSON.stringify(project),
    );
  }

  saveRefinement(id: string, taskId: string, cycle: number, history: RefinementHistory): void {
    this.database.prepare(`
      INSERT INTO refinement_history(requirement_id,task_id,cycle,payload) VALUES(?,?,?,?)
      ON CONFLICT(requirement_id,task_id,cycle) DO UPDATE SET payload=excluded.payload
    `).run(id, taskId, cycle, JSON.stringify(history));
  }

  refinementHistory(id: string): RefinementHistory[] {
    const rows = this.database.prepare(
      "SELECT payload FROM refinement_history WHERE requirement_id=? ORDER BY rowid"
    ).all(id) as {payload:string}[];
    return rows.map(row => JSON.parse(row.payload));
  }

  listRequirements(projectId?: string): Requirement[] {
    const statement = projectId
      ? this.database.prepare("SELECT payload FROM requirements WHERE project_id = ? ORDER BY rowid")
      : this.database.prepare(`SELECT payload FROM requirements WHERE project_id IN (
          SELECT id FROM projects WHERE json_extract(payload, '$.mcpStatus') IS NOT 'archived'
        ) ORDER BY rowid`);
    const rows = (projectId ? statement.all(projectId) : statement.all()) as Array<{ payload: string }>;
    return rows.map((row) => JSON.parse(row.payload) as Requirement);
  }

  getRequirement(id: string): Requirement | undefined {
    const row = this.database.prepare("SELECT payload FROM requirements WHERE id = ?").get(id) as
      | { payload: string }
      | undefined;
    return row ? JSON.parse(row.payload) as Requirement : undefined;
  }

  saveRequirement(requirement: Requirement): void {
    this.database.prepare(`
      INSERT INTO requirements (id, project_id, payload) VALUES (?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET project_id = excluded.project_id, payload = excluded.payload
    `).run(requirement.id, requirement.projectId, JSON.stringify(requirement));
  }

  saveCheckpoint(requirementId: string, state: GraphState): void {
    this.database.prepare(`
      INSERT INTO checkpoints (requirement_id, state_json, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(requirement_id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at
    `).run(requirementId, JSON.stringify(state), new Date().toISOString());
  }

  loadCheckpoint(requirementId: string): GraphState | undefined {
    const row = this.database.prepare(
      "SELECT state_json FROM checkpoints WHERE requirement_id = ?",
    ).get(requirementId) as { state_json: string } | undefined;
    return row ? JSON.parse(row.state_json) as GraphState : undefined;
  }

  langgraphCheckpointStats(threadId: string): {
    checkpoints: number;
    writes: number;
    latestCheckpointId: string | null;
    latestParentCheckpointId: string | null;
  } {
    const checkpoint = this.database.prepare(`
      SELECT checkpoint_id, parent_checkpoint_id
      FROM langgraph_checkpoints
      WHERE thread_id = ?
      ORDER BY saved_order DESC
      LIMIT 1
    `).get(threadId) as {
      checkpoint_id: string;
      parent_checkpoint_id: string | null;
    } | undefined;
    const checkpoints = this.database.prepare(
      "SELECT COUNT(*) AS count FROM langgraph_checkpoints WHERE thread_id = ?",
    ).get(threadId) as { count: number };
    const writes = this.database.prepare(
      "SELECT COUNT(*) AS count FROM langgraph_writes WHERE thread_id = ?",
    ).get(threadId) as { count: number };
    return {
      checkpoints: checkpoints.count,
      writes: writes.count,
      latestCheckpointId: checkpoint?.checkpoint_id ?? null,
      latestParentCheckpointId: checkpoint?.parent_checkpoint_id ?? null,
    };
  }

  resetLangGraphThread(threadId: string): void {
    this.database.prepare("DELETE FROM langgraph_writes WHERE thread_id = ?").run(threadId);
    this.database.prepare("DELETE FROM langgraph_checkpoints WHERE thread_id = ?").run(threadId);
    this.database.prepare("DELETE FROM checkpoints WHERE requirement_id = ?").run(threadId);
  }

  onEvent?: (event: EventRecord) => void;

  addEvent(event: Omit<EventRecord, "id">): EventRecord {
    const result = this.database.prepare(`
      INSERT INTO events (requirement_id, kind, message, stage, at) VALUES (?, ?, ?, ?, ?)
    `).run(event.requirementId, event.kind, event.message, event.stage, event.at);
    const saved = { ...event, id: Number(result.lastInsertRowid) };
    this.onEvent?.(saved);
    return saved;
  }

  events(requirementId: string): EventRecord[] {
    const rows = this.database.prepare(
      "SELECT * FROM events WHERE requirement_id = ? ORDER BY id",
    ).all(requirementId) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: Number(row.id),
      requirementId: String(row.requirement_id),
      kind: row.kind as EventRecord["kind"],
      message: String(row.message),
      stage: row.stage as EventRecord["stage"],
      at: String(row.at),
    }));
  }

  listAgentProfiles(): AgentProfile[] {
    return this.agents.profiles.list();
  }

  saveAgentProfile(profile: AgentProfile): void {
    this.agents.profiles.save(profile);
  }

  listAgentSessions(requirementId?: string): AgentSession[] {
    return this.agents.sessions.list(requirementId);
  }

  getAgentSession(id: string): AgentSession | undefined {
    return this.agents.sessions.get(id);
  }

  saveAgentSession(session: AgentSession): void {
    this.agents.sessions.save(session);
  }

  addAudit(eventType: string, message: string): void {
    this.database.prepare(
      "INSERT INTO audit_log (event_type, message, created_at) VALUES (?, ?, ?)",
    ).run(eventType, message, new Date().toISOString());
  }

  listAudit(limit = 200): Array<{ id: number; event_type: string; message: string; created_at: string }> {
    return this.database.prepare(
      "SELECT * FROM audit_log ORDER BY id DESC LIMIT ?",
    ).all(limit) as Array<{ id: number; event_type: string; message: string; created_at: string }>;
  }

  localCanvas(requirement: Requirement): CanvasItem[] {
    return buildLocalCanvas(requirement);
  }
}

function isWorkflowLockOwnerAlive(ownerPid: number, processToken: string): boolean {
  if (processToken === STORE_PROCESS_TOKEN) return true;
  try {
    process.kill(ownerPid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}
