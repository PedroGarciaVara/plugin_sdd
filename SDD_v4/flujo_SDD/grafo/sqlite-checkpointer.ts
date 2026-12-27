import type { RunnableConfig } from "@langchain/core/runnables";
import {
  BaseCheckpointSaver,
  type ChannelVersions,
  type Checkpoint,
  type CheckpointListOptions,
  type CheckpointMetadata,
  type CheckpointTuple,
  type PendingWrite,
} from "@langchain/langgraph-checkpoint";
import type { DatabaseSync } from "node:sqlite";

type StoredTuple = {
  checkpointId: string;
  parentCheckpointId: string | null;
  checkpointType: string;
  checkpointValue: Uint8Array;
  metadataType: string;
  metadataValue: Uint8Array;
};

function configurable(config: RunnableConfig): Record<string, unknown> {
  return (config.configurable ?? {}) as Record<string, unknown>;
}

function scope(config: RunnableConfig): { threadId: string; namespace: string } {
  const threadId = configurable(config).thread_id;
  if (typeof threadId !== "string" || threadId.length === 0) {
    throw new Error("LangGraph checkpoint requires a thread_id.");
  }
  return {
    threadId,
    namespace: typeof configurable(config).checkpoint_ns === "string"
      ? String(configurable(config).checkpoint_ns)
      : "",
  };
}

function checkpointId(config: RunnableConfig): string | undefined {
  const id = configurable(config).checkpoint_id;
  return typeof id === "string" ? id : undefined;
}

function withCheckpointId(config: RunnableConfig, id: string): RunnableConfig {
  return {
    ...config,
    configurable: { ...configurable(config), checkpoint_id: id },
  };
}

export class SqliteSaver extends BaseCheckpointSaver {
  constructor(private readonly database: DatabaseSync) {
    super();
    database.exec(`
      CREATE TABLE IF NOT EXISTS langgraph_checkpoints (
        saved_order INTEGER PRIMARY KEY AUTOINCREMENT,
        thread_id TEXT NOT NULL,
        checkpoint_ns TEXT NOT NULL,
        checkpoint_id TEXT NOT NULL,
        parent_checkpoint_id TEXT,
        checkpoint_type TEXT NOT NULL,
        checkpoint_value BLOB NOT NULL,
        metadata_type TEXT NOT NULL,
        metadata_value BLOB NOT NULL,
        UNIQUE(thread_id, checkpoint_ns, checkpoint_id)
      );
      CREATE INDEX IF NOT EXISTS langgraph_checkpoint_lookup
        ON langgraph_checkpoints(thread_id, checkpoint_ns, saved_order);
      CREATE TABLE IF NOT EXISTS langgraph_writes (
        thread_id TEXT NOT NULL,
        checkpoint_ns TEXT NOT NULL,
        checkpoint_id TEXT NOT NULL,
        task_path TEXT NOT NULL,
        task_id TEXT NOT NULL,
        write_index INTEGER NOT NULL,
        channel TEXT NOT NULL,
        value_type TEXT NOT NULL,
        value BLOB NOT NULL,
        PRIMARY KEY(thread_id, checkpoint_ns, checkpoint_id, task_path, task_id, write_index)
      );
    `);
  }

  override async getTuple(config: RunnableConfig): Promise<CheckpointTuple | undefined> {
    const checkpointScope = scope(config);
    const requestedId = checkpointId(config);
    const row = this.database.prepare(`
      SELECT checkpoint_id AS checkpointId, parent_checkpoint_id AS parentCheckpointId,
             checkpoint_type AS checkpointType, checkpoint_value AS checkpointValue,
             metadata_type AS metadataType, metadata_value AS metadataValue
      FROM langgraph_checkpoints
      WHERE thread_id = ? AND checkpoint_ns = ?
        AND (? IS NULL OR checkpoint_id = ?)
      ORDER BY saved_order DESC
      LIMIT 1
    `).get(checkpointScope.threadId, checkpointScope.namespace, requestedId ?? null, requestedId ?? null) as
      | StoredTuple
      | undefined;
    if (!row) return undefined;

    const checkpoint = await this.serde.loadsTyped(
      row.checkpointType,
      row.checkpointValue,
    ) as Checkpoint;
    const metadata = await this.serde.loadsTyped(
      row.metadataType,
      row.metadataValue,
    ) as CheckpointMetadata;
    const writes = this.database.prepare(`
      SELECT task_id, channel, value_type, value
      FROM langgraph_writes
      WHERE thread_id = ? AND checkpoint_ns = ? AND checkpoint_id = ?
      ORDER BY task_path, task_id, write_index
    `).all(checkpointScope.threadId, checkpointScope.namespace, row.checkpointId) as Array<{
      task_id: string;
      channel: string;
      value_type: string;
      value: Uint8Array;
    }>;
    const pendingWrites = await Promise.all(writes.map(async (write): Promise<[string, string, unknown]> => [
      write.task_id,
      write.channel,
      await this.serde.loadsTyped(write.value_type, write.value),
    ]));

    return {
      config: withCheckpointId(config, row.checkpointId),
      checkpoint,
      metadata,
      ...(row.parentCheckpointId
        ? { parentConfig: withCheckpointId(config, row.parentCheckpointId) }
        : {}),
      pendingWrites,
    };
  }

  override async *list(
    config: RunnableConfig,
    options?: CheckpointListOptions,
  ): AsyncGenerator<CheckpointTuple> {
    const checkpointScope = scope(config);
    const beforeId = options?.before ? checkpointId(options.before) : undefined;
    const ids = this.database.prepare(`
      SELECT checkpoint_id
      FROM langgraph_checkpoints
      WHERE thread_id = ? AND checkpoint_ns = ?
        AND (? IS NULL OR saved_order < (
          SELECT saved_order FROM langgraph_checkpoints
          WHERE thread_id = ? AND checkpoint_id = ?
        ))
      ORDER BY saved_order DESC
      ${options?.limit ? "LIMIT ?" : ""}
    `).all(
      checkpointScope.threadId,
      checkpointScope.namespace,
      beforeId ?? null,
      checkpointScope.threadId,
      beforeId ?? "",
      ...(options?.limit ? [options.limit] : []),
    ) as Array<{ checkpoint_id: string }>;
    for (const row of ids) {
      const tuple = await this.getTuple(withCheckpointId(config, row.checkpoint_id));
      if (tuple) yield tuple;
    }
  }

  override async put(
    config: RunnableConfig,
    checkpoint: Checkpoint,
    metadata: CheckpointMetadata,
    newVersions: ChannelVersions,
  ): Promise<RunnableConfig> {
    void newVersions;
    const checkpointScope = scope(config);
    const [checkpointType, checkpointValue] = await this.serde.dumpsTyped(checkpoint);
    const [metadataType, metadataValue] = await this.serde.dumpsTyped(metadata);
    this.database.prepare(`
      INSERT INTO langgraph_checkpoints
        (thread_id, checkpoint_ns, checkpoint_id, parent_checkpoint_id,
         checkpoint_type, checkpoint_value, metadata_type, metadata_value)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(thread_id, checkpoint_ns, checkpoint_id) DO UPDATE SET
        parent_checkpoint_id = excluded.parent_checkpoint_id,
        checkpoint_type = excluded.checkpoint_type,
        checkpoint_value = excluded.checkpoint_value,
        metadata_type = excluded.metadata_type,
        metadata_value = excluded.metadata_value
    `).run(
      checkpointScope.threadId,
      checkpointScope.namespace,
      checkpoint.id,
      checkpointId(config) ?? null,
      checkpointType,
      Buffer.from(checkpointValue),
      metadataType,
      Buffer.from(metadataValue),
    );
    return withCheckpointId(config, checkpoint.id);
  }

  override async putWrites(
    config: RunnableConfig,
    writes: PendingWrite[],
    taskId: string,
    taskPath = "",
  ): Promise<void> {
    const checkpointScope = scope(config);
    const id = checkpointId(config) ?? "";
    for (let index = 0; index < writes.length; index += 1) {
      const [channel, value] = writes[index]!;
      const [valueType, bytes] = await this.serde.dumpsTyped(value);
      this.database.prepare(`
        INSERT OR REPLACE INTO langgraph_writes
          (thread_id, checkpoint_ns, checkpoint_id, task_path, task_id, write_index,
           channel, value_type, value)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        checkpointScope.threadId,
        checkpointScope.namespace,
        id,
        taskPath,
        taskId,
        index,
        channel,
        valueType,
        Buffer.from(bytes),
      );
    }
  }

  override async deleteThread(threadId: string): Promise<void> {
    this.database.prepare("DELETE FROM langgraph_writes WHERE thread_id = ?").run(threadId);
    this.database.prepare("DELETE FROM langgraph_checkpoints WHERE thread_id = ?").run(threadId);
  }
}
