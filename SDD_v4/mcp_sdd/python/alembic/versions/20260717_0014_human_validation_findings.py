"""Add auditable human validation and typed verification findings.

Revision ID: 20260717_0014
Revises: 20260717_0013
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "20260717_0014"
down_revision: str | None = "20260717_0013"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "human_validation_event",
        sa.Column(
            "human_validation_event_id",
            postgresql.UUID(as_uuid=True),
            nullable=False,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("tool", sa.Text(), nullable=False),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("change_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("phase", sa.Text(), nullable=False),
        sa.Column(
            "artifact_ids_json",
            postgresql.JSONB(),
            nullable=False,
            server_default="[]",
        ),
        sa.Column("actor_logical", sa.Text(), nullable=False),
        sa.Column("result", sa.Text(), nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.CheckConstraint(
            "phase IN ('spec', 'tasks', 'apply', 'verify', 'archive')",
            name="ck_core_human_validation_phase",
        ),
        sa.CheckConstraint(
            "result IN ('approved', 'rejected', 'validated')",
            name="ck_core_human_validation_result",
        ),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["core.project.project_id"],
            name="fk_core_human_validation_project",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint(
            "human_validation_event_id",
            name="pk_core_human_validation_event",
        ),
        schema="core",
    )
    op.add_column(
        "finding",
        sa.Column("finding_type", sa.Text(), nullable=False, server_default="non_conformity"),
        schema="verify",
    )
    op.add_column("finding", sa.Column("rule_key", sa.Text(), nullable=True), schema="verify")
    op.add_column("finding", sa.Column("check_key", sa.Text(), nullable=True), schema="verify")
    op.add_column(
        "finding",
        sa.Column(
            "linked_artifact_ids",
            postgresql.JSONB(),
            nullable=False,
            server_default="[]",
        ),
        schema="verify",
    )
    op.create_check_constraint(
        "ck_verify_finding_type",
        "finding",
        "finding_type IN ('non_conformity', 'observation', 'amendment')",
        schema="verify",
    )


def downgrade() -> None:
    op.drop_constraint("ck_verify_finding_type", "finding", schema="verify")
    op.drop_column("finding", "linked_artifact_ids", schema="verify")
    op.drop_column("finding", "check_key", schema="verify")
    op.drop_column("finding", "rule_key", schema="verify")
    op.drop_column("finding", "finding_type", schema="verify")
    op.drop_table("human_validation_event", schema="core")
