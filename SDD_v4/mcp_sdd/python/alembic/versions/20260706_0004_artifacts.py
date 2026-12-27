"""Create core artifact and artifact version tables.

Revision ID: 20260706_0004
Revises: 20260706_0003
Create Date: 2026-07-06
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "20260706_0004"
down_revision: str | None = "20260706_0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "artifact",
        sa.Column(
            "artifact_id",
            postgresql.UUID(as_uuid=True),
            nullable=False,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("artifact_key", sa.Text(), nullable=False),
        sa.Column("artifact_type", sa.Text(), nullable=False),
        sa.Column("phase", sa.Text(), nullable=True),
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
            "status IN ('draft', 'active', 'superseded', 'archived')",
            name="ck_core_artifact_status",
        ),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["core.project.project_id"],
            name="fk_core_artifact_project",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("artifact_id", name="pk_core_artifact"),
        sa.UniqueConstraint("project_id", "artifact_key", name="uq_core_artifact_project_key"),
        schema="core",
    )
    op.create_table(
        "artifact_version",
        sa.Column(
            "artifact_version_id",
            postgresql.UUID(as_uuid=True),
            nullable=False,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("artifact_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("version_number", sa.Integer(), nullable=False),
        sa.Column("content_hash", sa.Text(), nullable=False),
        sa.Column("payload_json", postgresql.JSONB(), nullable=False),
        sa.Column("author", sa.Text(), nullable=True),
        sa.Column("agent", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint("version_number > 0", name="ck_core_artifact_version_positive"),
        sa.ForeignKeyConstraint(
            ["artifact_id"],
            ["core.artifact.artifact_id"],
            name="fk_core_artifact_version_artifact",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["core.project.project_id"],
            name="fk_core_artifact_version_project",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("artifact_version_id", name="pk_core_artifact_version"),
        sa.UniqueConstraint(
            "artifact_id",
            "version_number",
            name="uq_core_artifact_version_number",
        ),
        schema="core",
    )


def downgrade() -> None:
    op.drop_table("artifact_version", schema="core")
    op.drop_table("artifact", schema="core")
