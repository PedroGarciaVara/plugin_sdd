import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { IncrementStore } from "../../SDD_v4/flujo_SDD/adapters/increment-store.js";

async function withStore(run: (store: IncrementStore, database: DatabaseSync) => void | Promise<void>) {
  const directory = await mkdtemp(join(tmpdir(), "sdd-v4-increment-"));
  const database = new DatabaseSync(join(directory, "increments.sqlite"));
  const store = new IncrementStore(database);
  try {
    await run(store, database);
  } finally {
    database.close();
    await rm(directory, { recursive: true, force: true });
  }
}

test("crea borradores incompletos y preserva historial de revisiones", async () => {
  await withStore(async (store) => {
    const created = store.create("project-1", {
      parentId: null,
      title: "Borrador",
      text: "",
      criteria: "",
    });

    assert.equal(created.projectId, "project-1");
    assert.equal(created.status, "draft");
    assert.equal(created.revision, 1);
    assert.equal(created.requirementId, null);

    const edited = store.edit("project-1", created.id, 1, {
      title: "Borrador editado",
      text: "Texto",
      criteria: "Criterio",
    });
    assert.equal(edited.revision, 2);

    const history = store.history("project-1", created.id);
    assert.deepEqual(history.map((item) => item.revision), [1, 2]);
    assert.equal(history[0].title, "Borrador");
  });
});

test("dedupe por proyecto devuelve el mismo incremento ante replays", async () => {
  await withStore((store) => {
    const first = store.create("project-1", {
      parentId: null,
      title: "Idempotente",
      text: "",
      criteria: "",
    }, "implementation", "replay-1");
    const replay = store.create("project-1", {
      parentId: null,
      title: "Distinto",
      text: "No debe reemplazar",
      criteria: "",
    }, "implementation", "replay-1");
    const otherProject = store.create("project-2", {
      parentId: null,
      title: "Otro proyecto",
      text: "",
      criteria: "",
    }, "implementation", "replay-1");

    assert.equal(replay.id, first.id);
    assert.notEqual(otherProject.id, first.id);
  });
});

test("aplica concurrencia optimista y estados publicados o descartados", async () => {
  await withStore((store) => {
    const draft = store.create("project-1", {
      parentId: null,
      title: "Validar",
      text: "",
      criteria: "",
    });
    assert.throws(
      () => store.edit("project-1", draft.id, 0, { title: "x", text: "", criteria: "" }),
      /revision/,
    );
    assert.throws(
      () => store.edit("project-1", draft.id, 99, { title: "x", text: "", criteria: "" }),
      /revision/,
    );

    const published = store.finish("project-1", draft.id, 1, "requirement-1");
    assert.equal(published.status, "published");
    assert.equal(published.requirementId, "requirement-1");
    assert.equal(published.revision, 2);
    assert.throws(
      () => store.edit("project-1", draft.id, 2, { title: "No", text: "", criteria: "" }),
      /borrador/,
    );

    const dismissedDraft = store.create("project-1", {
      parentId: draft.id,
      title: "Descartar",
      text: "",
      criteria: "",
    });
    const dismissed = store.finish("project-1", dismissedDraft.id, 1, null);
    assert.equal(dismissed.status, "dismissed");
    assert.equal(dismissed.requirementId, null);
  });
});

test("valida limites y cadenas con errores en espanol", async () => {
  await withStore((store) => {
    assert.throws(
      () => store.create("project-1", { parentId: null, title: "", text: "", criteria: "" }),
      /title/,
    );
    assert.throws(
      () => store.create("project-1", { parentId: null, title: "x".repeat(161), text: "", criteria: "" }),
      /160/,
    );
    assert.throws(
      () => store.create("project-1", { parentId: null, title: "x", text: "x".repeat(12001), criteria: "" }),
      /12000/,
    );
    assert.throws(
      () => store.create("project-1", { parentId: null, title: "x", text: "", criteria: "x".repeat(4001) }),
      /4000/,
    );
  });
});
