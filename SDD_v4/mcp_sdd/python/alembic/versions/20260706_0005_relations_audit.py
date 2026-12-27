"""Create relation and audit log tables.

Revision ID: 20260706_0005
Revises: 20260706_0004
Create Date: 2026-07-06
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "20260706_0005"
down_revision: str | None = "20260706_0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "relation",
        sa.Column(
            "relation_id",
            postgresql.UUID(as_uuid=True),
            nullable=False,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("source_artifact_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("target_artifact_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("relation_type", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False, server_default="active"),
        sa.Column("justification", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint("status IN ('active', 'deprecated')", name="ck_core_relation_status"),
        sa.CheckConstraint(
            "source_artifact_id <> target_artifact_id",
            name="ck_core_relation_not_self",
        ),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["core.project.project_id"],
            name="fk_core_relation_project",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["source_artifact_id"],
            ["core.artifact.artifact_id"],
            name="fk_core_relation_source_artifact",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["target_artifact_id"],
            ["core.artifact.artifact_id"],
            name="fk_core_relation_target_artifact",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("relation_id", name="pk_core_relation"),
        schema="core",
    )
    op.create_table(
        "audit_log",
        sa.Column(
            "audit_log_id",
            postgresql.UUID(as_uuid=True),
            nullable=False,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("tool", sa.Text(), nullable=False),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("change_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("phase", sa.Text(), nullable=True),
        sa.Column("artifact_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("artifact_version_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("result", sa.Text(), nullable=False),
        sa.Column("error_code", sa.Text(), nullable=True),
        sa.Column("payload_json", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint("result IN ('success', 'failure')", name="ck_core_audit_log_result"),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["core.project.project_id"],
            name="fk_core_audit_log_project",
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["artifact_id"],
            ["core.artifact.artifact_id"],
            name="fk_core_audit_log_artifact",
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["artifact_version_id"],
            ["core.artifact_version.artifact_version_id"],
            name="fk_core_audit_log_artifact_version",
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("audit_log_id", name="pk_core_audit_log"),
        schema="core",
    )


def downgrade() -> None:
    op.drop_table("audit_log", schema="core")
    op.drop_table("relation", schema="core")
