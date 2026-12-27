import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { Increment } from "@sdd-v4/domain";
export type { Increment } from "@sdd-v4/domain";

type CreateInput = {
  parentId: string | null;
  title: string;
  text: string;
  criteria: string;
};

type EditInput = {
  title: string;
  text: string;
  criteria: string;
};

type IncrementRow = {
  payload: string;
};

export class IncrementStore {
  constructor(private readonly database: DatabaseSync) {
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS increment_current (
        project_id TEXT NOT NULL,
        id TEXT NOT NULL,
        revision INTEGER NOT NULL,
        payload TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (project_id, id)
      );
      CREATE TABLE IF NOT EXISTS increment_history (
        project_id TEXT NOT NULL,
        id TEXT NOT NULL,
        revision INTEGER NOT NULL,
        payload TEXT NOT NULL,
        PRIMARY KEY (project_id, id, revision)
      );
      CREATE TABLE IF NOT EXISTS increment_dedupe (
        project_id TEXT NOT NULL,
        dedupe_key TEXT NOT NULL,
        id TEXT NOT NULL,
        PRIMARY KEY (project_id, dedupe_key)
      );
    `);
  }

  list(projectId: string): Increment[] {
    this.validateRequiredString(projectId, "projectId");
    const rows = this.database.prepare(`
      SELECT payload
      FROM increment_current
      WHERE project_id = ?
      ORDER BY updated_at DESC, id ASC
    `).all(projectId) as IncrementRow[];
    return rows.map((row) => JSON.parse(row.payload) as Increment);
  }

  get(projectId: string, id: string): Increment | undefined {
    this.validateRequiredString(projectId, "projectId");
    this.validateRequiredString(id, "id");
    const row = this.database.prepare(`
      SELECT payload
      FROM increment_current
      WHERE project_id = ? AND id = ?
    `).get(projectId, id) as IncrementRow | undefined;
    return row ? JSON.parse(row.payload) as Increment : undefined;
  }

  history(projectId: string, id: string): Increment[] {
    this.validateRequiredString(projectId, "projectId");
    this.validateRequiredString(id, "id");
    const rows = this.database.prepare(`
      SELECT payload
      FROM increment_history
      WHERE project_id = ? AND id = ?
      ORDER BY revision ASC
    `).all(projectId, id) as IncrementRow[];
    return rows.map((row) => JSON.parse(row.payload) as Increment);
  }

  create(
    projectId: string,
    input: CreateInput,
    source: Increment["source"] = "manual",
    dedupeKey?: string,
  ): Increment {
    this.validateRequiredString(projectId, "projectId");
    this.validateCreateInput(input);
    this.validateSource(source);
    if (dedupeKey !== undefined) {
      this.validateRequiredString(dedupeKey, "dedupeKey");
      const duplicate = this.database.prepare(`
        SELECT id
        FROM increment_dedupe
        WHERE project_id = ? AND dedupe_key = ?
      `).get(projectId, dedupeKey) as { id: string } | undefined;
      if (duplicate) {
        return this.get(projectId, duplicate.id)!;
      }
    }

    const increment: Increment = {
      id: randomUUID(),
      projectId,
      parentId: input.parentId,
      source,
      title: input.title,
      text: input.text,
      criteria: input.criteria,
      revision: 1,
      status: "draft",
      requirementId: null,
      updatedAt: new Date().toISOString(),
    };

    this.database.exec("BEGIN");
    try {
      this.insertCurrent(increment);
      this.insertHistory(increment);
      if (dedupeKey !== undefined) {
        this.database.prepare(`
          INSERT INTO increment_dedupe (project_id, dedupe_key, id)
          VALUES (?, ?, ?)
        `).run(projectId, dedupeKey, increment.id);
      }
      this.database.exec("COMMIT");
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
    return increment;
  }

  edit(
    projectId: string,
    id: string,
    revision: number,
    input: EditInput,
  ): Increment {
    this.validateRequiredString(projectId, "projectId");
    this.validateRequiredString(id, "id");
    this.validateRevision(revision);
    this.validateEditInput(input);
    const current = this.requireCurrent(projectId, id);
    this.assertRevision(current, revision);
    if (current.status !== "draft") {
      throw new Error("Solo se puede editar un incremento en borrador");
    }

    const edited: Increment = {
      ...current,
      title: input.title,
      text: input.text,
      criteria: input.criteria,
      revision: revision + 1,
      updatedAt: new Date().toISOString(),
    };

    this.database.exec("BEGIN");
    try {
      this.updateCurrent(projectId, id, revision, edited);
      this.insertHistory(edited);
      this.database.exec("COMMIT");
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
    return edited;
  }

  finish(
    projectId: string,
    id: string,
    revision: number,
    requirementId: string | null,
  ): Increment {
    this.validateRequiredString(projectId, "projectId");
    this.validateRequiredString(id, "id");
    this.validateRevision(revision);
    if (requirementId !== null) {
      this.validateRequiredString(requirementId, "requirementId");
    }
    const current = this.requireCurrent(projectId, id);
    this.assertRevision(current, revision);
    if (current.status !== "draft") {
      throw new Error("Solo se puede finalizar un incremento en borrador");
    }

    const finished: Increment = {
      ...current,
      revision: revision + 1,
      status: requirementId === null ? "dismissed" : "published",
      requirementId,
      updatedAt: new Date().toISOString(),
    };

    this.database.exec("SAVEPOINT finish_increment");
    try {
      this.updateCurrent(projectId, id, revision, finished);
      this.insertHistory(finished);
      this.database.exec("RELEASE finish_increment");
    } catch (error) {
      this.database.exec("ROLLBACK TO finish_increment; RELEASE finish_increment");
      throw error;
    }
    return finished;
  }

  private insertCurrent(increment: Increment): void {
    this.database.prepare(`
      INSERT INTO increment_current (project_id, id, revision, payload, updated_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      increment.projectId,
      increment.id,
      increment.revision,
      JSON.stringify(increment),
      increment.updatedAt,
    );
  }

  private insertHistory(increment: Increment): void {
    this.database.prepare(`
      INSERT INTO increment_history (project_id, id, revision, payload)
      VALUES (?, ?, ?, ?)
    `).run(
      increment.projectId,
      increment.id,
      increment.revision,
      JSON.stringify(increment),
    );
  }

  private updateCurrent(
    projectId: string,
    id: string,
    expectedRevision: number,
    increment: Increment,
  ): void {
    const result = this.database.prepare(`
      UPDATE increment_current
      SET revision = ?, payload = ?, updated_at = ?
      WHERE project_id = ? AND id = ? AND revision = ?
    `).run(
      increment.revision,
      JSON.stringify(increment),
      increment.updatedAt,
      projectId,
      id,
      expectedRevision,
    );
    if (Number(result.changes) !== 1) {
      throw new Error("Conflicto de revision: el incremento cambio mientras se editaba");
    }
  }

  private requireCurrent(projectId: string, id: string): Increment {
    const current = this.get(projectId, id);
    if (!current) {
      throw new Error("Incremento no encontrado");
    }
    return current;
  }

  private assertRevision(increment: Increment, revision: number): void {
    if (increment.revision !== revision) {
      throw new Error("Conflicto de revision: la revision proporcionada no coincide");
    }
  }

  private validateCreateInput(input: CreateInput): void {
    if (!input || typeof input !== "object") {
      throw new Error("La entrada del incremento no es valida");
    }
    if (input.parentId !== null) {
      this.validateRequiredString(input.parentId, "parentId");
    }
    this.validateTextFields(input.title, input.text, input.criteria);
  }

  private validateEditInput(input: EditInput): void {
    if (!input || typeof input !== "object") {
      throw new Error("La entrada del incremento no es valida");
    }
    this.validateTextFields(input.title, input.text, input.criteria);
  }

  private validateTextFields(title: unknown, text: unknown, criteria: unknown): void {
    this.validateRequiredString(title, "title");
    if (typeof text !== "string") {
      throw new Error("text debe ser una cadena");
    }
    if (typeof criteria !== "string") {
      throw new Error("criteria debe ser una cadena");
    }
    if (title.length > 160) {
      throw new Error("title no puede superar 160 caracteres");
    }
    if (text.length > 12000) {
      throw new Error("text no puede superar 12000 caracteres");
    }
    if (criteria.length > 4000) {
      throw Error("criteria no puede superar 4000 caracteres");
    }
  }

  private validateRequiredString(value: unknown, name: string): asserts value is string {
    if (typeof value !== "string" || value.trim().length === 0) {
      throw new Error(`${name} debe ser una cadena no vacia`);
    }
  }

  private validateRevision(revision: unknown): asserts revision is number {
    if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 1) {
      throw new Error("revision debe ser un entero positivo");
    }
  }

  private validateSource(source: unknown): void {
    if (source !== "manual" && source !== "implementation" && source !== "testing") {
      throw new Error("source no es valido");
    }
  }
}
