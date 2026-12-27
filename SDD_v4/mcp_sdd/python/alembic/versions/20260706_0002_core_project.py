"""Create core project table.

Revision ID: 20260706_0002
Revises: 20260706_0001
Create Date: 2026-07-06
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "20260706_0002"
down_revision: str | None = "20260706_0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "project",
        sa.Column(
            "project_id",
            postgresql.UUID(as_uuid=True),
            nullable=False,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("local_path", sa.Text(), nullable=False),
        sa.Column("gitlab_repository_url", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False, server_default="active"),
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
            "status IN ('active', 'archived', 'disabled')",
            name="ck_core_project_status",
        ),
        sa.PrimaryKeyConstraint("project_id", name="pk_core_project"),
        sa.UniqueConstraint("local_path", name="uq_core_project_local_path"),
        sa.UniqueConstraint("name", name="uq_core_project_name"),
        schema="core",
    )


def downgrade() -> None:
    op.drop_table("project", schema="core")
