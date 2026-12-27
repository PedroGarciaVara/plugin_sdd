"""Create core idempotency records.

Revision ID: 20260713_0011
Revises: 20260706_0010
Create Date: 2026-07-13
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "20260713_0011"
down_revision: str | None = "20260706_0010"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "idempotency_record",
        sa.Column(
            "idempotency_record_id",
            postgresql.UUID(as_uuid=True),
            nullable=False,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("tool_name", sa.Text(), nullable=False),
        sa.Column("idempotency_key", sa.Text(), nullable=False),
        sa.Column("payload_hash", sa.Text(), nullable=False),
        sa.Column("payload_json", postgresql.JSONB(), nullable=False),
        sa.Column("response_envelope", postgresql.JSONB(), nullable=False),
        sa.Column("artifact_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("current_version", sa.Integer(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint(
            "idempotency_key <> ''",
            name="ck_core_idempotency_key_not_empty",
        ),
        sa.CheckConstraint(
            "payload_hash <> ''",
            name="ck_core_idempotency_payload_hash_not_empty",
        ),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["core.project.project_id"],
            name="fk_core_idempotency_record_project",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["artifact_id"],
            ["core.artifact.artifact_id"],
            name="fk_core_idempotency_record_artifact",
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint(
            "idempotency_record_id",
            name="pk_core_idempotency_record",
        ),
        sa.UniqueConstraint(
            "project_id",
            "tool_name",
            "idempotency_key",
            name="uq_core_idempotency_scope",
        ),
        schema="core",
    )


def downgrade() -> None:
    op.drop_table("idempotency_record", schema="core")
