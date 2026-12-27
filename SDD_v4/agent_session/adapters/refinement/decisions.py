"""Experimental, host-only scope decisions. No canonical MCP mutations."""

import json
import sqlite3
from contextlib import closing
from pathlib import Path


class DecisionStore:
    """One immutable decision per proposal, at most one approval per base revision."""

    def __init__(self, path):
        self.path = Path(path).resolve()
        with closing(sqlite3.connect(self.path)) as db:
            db.executescript("""
            CREATE TABLE IF NOT EXISTS proposals(
                id TEXT PRIMARY KEY, workspace TEXT NOT NULL, task TEXT NOT NULL,
                spec_version INTEGER NOT NULL, task_revision INTEGER NOT NULL,
                body TEXT NOT NULL, decision TEXT CHECK(decision IN ('approve','reject')),
                actor TEXT, decided_at TEXT);
            CREATE UNIQUE INDEX IF NOT EXISTS single_approval
            ON proposals(workspace,task,spec_version,task_revision)
            WHERE decision='approve';
            """)

    def register(self, repo, proposal):
        root = Path(repo).resolve()
        if self.path.is_relative_to(root):
            raise ValueError("El registro de decisiones debe estar fuera del worktree.")
        data = json.dumps(proposal, sort_keys=True, ensure_ascii=False)
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute(
                """INSERT INTO proposals(id, workspace, task, spec_version, task_revision, body)
                VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING""",
                (
                    proposal["proposal_id"],
                    str(root),
                    proposal["task_id"],
                    proposal["base_spec_version"],
                    proposal["base_task_revision"],
                    data,
                ),
            )
            row = db.execute(
                "SELECT workspace, body FROM proposals WHERE id=?",
                (proposal["proposal_id"],),
            ).fetchone()
            if row != (str(root), data):
                raise ValueError("La propuesta registrada ha cambiado.")

    def read(self, proposal_id):
        with closing(sqlite3.connect(self.path)) as db:
            db.row_factory = sqlite3.Row
            row = db.execute(
                "SELECT id, body, decision, actor, decided_at FROM proposals WHERE id=?",
                (proposal_id,),
            ).fetchone()
            if not row:
                raise ValueError("Propuesta desconocida")
            return {**dict(row), "body": json.loads(row["body"])}

    def decide(self, proposal_id, decision, actor):
        if (
            decision not in ("approve", "reject")
            or not isinstance(actor, str)
            or not actor.strip()
        ):
            raise ValueError("Decisión o responsable no válido")
        with closing(sqlite3.connect(self.path)) as db, db:
            try:
                written = db.execute(
                    """UPDATE proposals SET decision=?,actor=?,decided_at=CURRENT_TIMESTAMP
                    WHERE id=? AND decision IS NULL""",
                    (decision, actor.strip(), proposal_id),
                )
            except sqlite3.IntegrityError as exc:
                raise ValueError(
                    "Ya existe una revisión aprobada sobre esta base"
                ) from exc
            if written.rowcount != 1:
                raise ValueError("Propuesta ausente o ya resuelta")
