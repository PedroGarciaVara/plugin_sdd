import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import initSqlJs, { type Database } from 'sql.js';

export interface AgentRecord {
  id: number;
  agent_name: string;
  title: string;
  status: string;
  created_at: string;
}

export class AgentLogStore {
  private readonly databasePath: string;
  private databasePromise: Promise<Database> | undefined;
  private writeQueue: Promise<void> = Promise.resolve();

  public constructor(databasePath: string) {
    this.databasePath = databasePath;
  }

  public async write_agent_record(agent_name: string, title: string, status: string): Promise<AgentRecord> {
    const operation = this.writeQueue.then(() => this.insertRecord(agent_name, title, status));
    this.writeQueue = operation.then(() => undefined, () => undefined);
    return operation;
  }

  private async insertRecord(agent_name: string, title: string, status: string): Promise<AgentRecord> {
    const database = await this.getDatabase();
    const createdAt = new Date().toISOString();
    database
      .prepare(
        'INSERT INTO agent_log (agent_name, title, status, created_at) VALUES (?, ?, ?, ?)',
      )
      .run([agent_name, title, status, createdAt]);
    const inserted = database.exec(
      'SELECT id, agent_name, title, status, created_at FROM agent_log WHERE id = last_insert_rowid()',
    )[0];
    if (!inserted || inserted.values.length !== 1) {
      throw new Error('No se pudo recuperar el registro de agente recién escrito.');
    }
    await this.persist(database);
    const [id, agentName, recordTitle, recordStatus, recordCreatedAt] = inserted.values[0];
    return {
      id: Number(id),
      agent_name: String(agentName),
      title: String(recordTitle),
      status: String(recordStatus),
      created_at: String(recordCreatedAt),
    };
  }

  public async get_all_agent_records(): Promise<AgentRecord[]> {
    const database = await this.getDatabase();
    const result = database.exec(
      'SELECT id, agent_name, title, status, created_at FROM agent_log ORDER BY id ASC',
    )[0];

    if (!result) {
      return [];
    }

    return result.values.map(([id, agentName, title, status, createdAt]) => ({
      id: Number(id),
      agent_name: String(agentName),
      title: String(title),
      status: String(status),
      created_at: String(createdAt),
    }));
  }

  public async dispose(): Promise<void> {
    await this.writeQueue;
    if (this.databasePromise) {
      (await this.databasePromise).close();
      this.databasePromise = undefined;
    }
  }

  private async getDatabase(): Promise<Database> {
    if (!this.databasePromise) {
      this.databasePromise = this.initializeDatabase();
    }
    return this.databasePromise;
  }

  private async initializeDatabase(): Promise<Database> {
    await fs.mkdir(path.dirname(this.databasePath), { recursive: true });
    let databaseBytes: Uint8Array | undefined;
    try {
      databaseBytes = await fs.readFile(this.databasePath);
    } catch (error: unknown) {
      if (!isFileNotFound(error)) {
        throw error;
      }
    }

    const sql = await initSqlJs({
      locateFile: (file) => require.resolve(`sql.js/dist/${file}`),
    });
    const database = new sql.Database(databaseBytes);
    database.run(
      'CREATE TABLE IF NOT EXISTS agent_log (id INTEGER PRIMARY KEY AUTOINCREMENT, agent_name TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL)',
    );
    await this.persist(database);
    return database;
  }

  private async persist(database: Database): Promise<void> {
    await fs.writeFile(this.databasePath, Buffer.from(database.export()));
  }
}

function isFileNotFound(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
