"""Add optimistic-lock versions and the change lifecycle root.

Revision ID: 20260717_0012
Revises: 20260713_0011
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "20260717_0012"
down_revision: str | None = "20260713_0011"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "change",
        sa.Column(
            "change_id",
            postgresql.UUID(as_uuid=True),
            nullable=False,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("change_key", sa.Text(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("objective", sa.Text(), nullable=True),
        sa.Column("status", sa.Text(), nullable=False, server_default="draft"),
        sa.Column("current_version", sa.Integer(), nullable=False, server_default="0"),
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
            "status IN ('draft', 'active', 'blocked', 'completed', 'archived')",
            name="ck_core_change_status",
        ),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["core.project.project_id"],
            name="fk_core_change_project",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("change_id", name="pk_core_change"),
        sa.UniqueConstraint("project_id", "change_key", name="uq_core_change_key"),
        schema="core",
    )
    for table in ("change_phase",):
        op.add_column(
            table,
            sa.Column("current_version", sa.Integer(), nullable=False, server_default="0"),
            schema="core",
        )
    for table in ("specification",):
        op.add_column(
            table,
            sa.Column("current_version", sa.Integer(), nullable=False, server_default="0"),
            schema="spec",
        )
    for table in ("task_plan", "task"):
        op.add_column(
            table,
            sa.Column("current_version", sa.Integer(), nullable=False, server_default="0"),
            schema="tasks",
        )


def downgrade() -> None:
    op.drop_column("task", "current_version", schema="tasks")
    op.drop_column("task_plan", "current_version", schema="tasks")
    op.drop_column("specification", "current_version", schema="spec")
    op.drop_column("change_phase", "current_version", schema="core")
    op.drop_table("change", schema="core")
