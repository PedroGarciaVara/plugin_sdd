"""Create core change phase table.

Revision ID: 20260706_0006
Revises: 20260706_0005
Create Date: 2026-07-06
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "20260706_0006"
down_revision: str | None = "20260706_0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "change_phase",
        sa.Column(
            "change_phase_id",
            postgresql.UUID(as_uuid=True),
            nullable=False,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("change_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("phase", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False, server_default="not_started"),
        sa.Column("input_artifacts", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("output_artifacts", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("blocking_reason", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint(
            "status IN ('not_started', 'in_progress', 'blocked', 'completed', 'superseded')",
            name="ck_core_change_phase_status",
        ),
        sa.CheckConstraint(
            "status <> 'completed' OR output_artifacts <> '[]'::jsonb",
            name="ck_core_change_phase_completed_outputs",
        ),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["core.project.project_id"],
            name="fk_core_change_phase_project",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("change_phase_id", name="pk_core_change_phase"),
        sa.UniqueConstraint("project_id", "change_id", "phase", name="uq_core_change_phase"),
        schema="core",
    )


def downgrade() -> None:
    op.drop_table("change_phase", schema="core")
