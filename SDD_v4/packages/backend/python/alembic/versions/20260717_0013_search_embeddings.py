"""Create project-scoped knowledge chunks, embeddings and recoverable jobs.

Revision ID: 20260717_0013
Revises: 20260717_0012
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "20260717_0013"
down_revision: str | None = "20260717_0012"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _uuid(name: str) -> sa.Column:
    return sa.Column(
        name,
        postgresql.UUID(as_uuid=True),
        nullable=False,
        server_default=sa.text("gen_random_uuid()"),
    )


def _timestamps() -> tuple[sa.Column, sa.Column]:
    return (
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
    )


def upgrade() -> None:
    op.create_table(
        "embedding_model_config",
        _uuid("embedding_config_id"),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("provider_key", sa.Text(), nullable=False),
        sa.Column("model_name", sa.Text(), nullable=False),
        sa.Column("api_base_url", sa.Text()),
        sa.Column("api_key_env_var", sa.Text()),
        sa.Column("dimensions", sa.Integer()),
        sa.Column("task_mode", sa.Text()),
        sa.Column("is_default", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("status", sa.Text(), nullable=False, server_default="active"),
        sa.Column("current_version", sa.Integer(), nullable=False, server_default="1"),
        *_timestamps(),
        sa.CheckConstraint(
            "status IN ('active', 'disabled')", name="ck_search_embedding_config_status"
        ),
        sa.CheckConstraint(
            "dimensions IS NULL OR dimensions > 0",
            name="ck_search_embedding_config_dimensions",
        ),
        sa.ForeignKeyConstraint(["project_id"], ["core.project.project_id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("embedding_config_id"),
        sa.UniqueConstraint(
            "project_id", "provider_key", "model_name", name="uq_search_embedding_config"
        ),
        schema="search",
    )
    op.create_table(
        "knowledge_chunk",
        _uuid("knowledge_chunk_id"),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("change_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("phase", sa.Text(), nullable=False),
        sa.Column("artifact_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("artifact_version_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("artifact_type", sa.Text(), nullable=False),
        sa.Column("title", sa.Text()),
        sa.Column("chunk_key", sa.Text(), nullable=False),
        sa.Column("chunk_index", sa.Integer(), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("content_hash", sa.Text(), nullable=False),
        sa.Column("tags", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("metadata_json", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.CheckConstraint("chunk_index >= 0", name="ck_search_knowledge_chunk_index"),
        sa.ForeignKeyConstraint(["project_id"], ["core.project.project_id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["change_id"], ["core.change.change_id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(
            ["artifact_id"], ["core.artifact.artifact_id"], ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["artifact_version_id"],
            ["core.artifact_version.artifact_version_id"],
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("knowledge_chunk_id"),
        sa.UniqueConstraint(
            "project_id",
            "artifact_version_id",
            "chunk_key",
            name="uq_search_knowledge_chunk_key",
        ),
        schema="search",
    )
    op.create_table(
        "knowledge_embedding",
        _uuid("knowledge_embedding_id"),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("knowledge_chunk_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("embedding_config_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("embedding_vector", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("dimensions", sa.Integer(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False, server_default="indexed"),
        sa.Column("is_stale", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("provider_error", sa.Text()),
        *_timestamps(),
        sa.CheckConstraint(
            "status IN ('pending', 'indexed', 'failed', 'stale')",
            name="ck_search_knowledge_embedding_status",
        ),
        sa.ForeignKeyConstraint(["project_id"], ["core.project.project_id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(
            ["knowledge_chunk_id"],
            ["search.knowledge_chunk.knowledge_chunk_id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["embedding_config_id"],
            ["search.embedding_model_config.embedding_config_id"],
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("knowledge_embedding_id"),
        sa.UniqueConstraint(
            "knowledge_chunk_id",
            "embedding_config_id",
            name="uq_search_knowledge_embedding_chunk_config",
        ),
        schema="search",
    )
    op.create_table(
        "embedding_job",
        _uuid("embedding_job_id"),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("change_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("phase", sa.Text(), nullable=False),
        sa.Column("artifact_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("artifact_version_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("knowledge_chunk_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("embedding_config_id", postgresql.UUID(as_uuid=True)),
        sa.Column("chunk_index", sa.Integer(), nullable=False),
        sa.Column("current_version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("status", sa.Text(), nullable=False, server_default="pending"),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("error_code", sa.Text()),
        sa.Column("message", sa.Text()),
        *_timestamps(),
        sa.CheckConstraint(
            "status IN ('pending', 'running', 'indexed', 'failed', 'stale')",
            name="ck_search_embedding_job_status",
        ),
        sa.CheckConstraint("attempts >= 0", name="ck_search_embedding_job_attempts"),
        sa.ForeignKeyConstraint(["project_id"], ["core.project.project_id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["change_id"], ["core.change.change_id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(
            ["artifact_id"], ["core.artifact.artifact_id"], ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["artifact_version_id"],
            ["core.artifact_version.artifact_version_id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["knowledge_chunk_id"],
            ["search.knowledge_chunk.knowledge_chunk_id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["embedding_config_id"],
            ["search.embedding_model_config.embedding_config_id"],
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("embedding_job_id"),
        schema="search",
    )


def downgrade() -> None:
    op.drop_table("embedding_job", schema="search")
    op.drop_table("knowledge_embedding", schema="search")
    op.drop_table("knowledge_chunk", schema="search")
    op.drop_table("embedding_model_config", schema="search")
