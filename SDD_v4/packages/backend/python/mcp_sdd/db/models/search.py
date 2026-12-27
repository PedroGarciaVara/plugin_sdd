"""Search, chunk and embedding persistence models."""

import uuid
from datetime import datetime
from typing import Literal

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Integer, Text, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from mcp_sdd.db.base import Base

EmbeddingConfigStatus = Literal["active", "disabled"]
EmbeddingJobStatus = Literal["pending", "running", "indexed", "failed", "stale"]


class EmbeddingModelConfig(Base):
    __tablename__ = "embedding_model_config"
    __table_args__ = (
        UniqueConstraint(
            "project_id", "provider_key", "model_name", name="uq_search_embedding_config"
        ),
        CheckConstraint(
            "status IN ('active', 'disabled')", name="ck_search_embedding_config_status"
        ),
        CheckConstraint(
            "dimensions IS NULL OR dimensions > 0", name="ck_search_embedding_config_dimensions"
        ),
        {"schema": "search"},
    )

    embedding_config_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.project.project_id", ondelete="RESTRICT"),
        nullable=False,
    )
    provider_key: Mapped[str] = mapped_column(Text, nullable=False)
    model_name: Mapped[str] = mapped_column(Text, nullable=False)
    api_base_url: Mapped[str | None] = mapped_column(Text)
    api_key_env_var: Mapped[str | None] = mapped_column(Text)
    dimensions: Mapped[int | None] = mapped_column(Integer)
    task_mode: Mapped[str | None] = mapped_column(Text)
    is_default: Mapped[bool] = mapped_column(nullable=False, default=False, server_default="false")
    status: Mapped[EmbeddingConfigStatus] = mapped_column(
        Text, nullable=False, default="active", server_default="active"
    )
    current_version: Mapped[int] = mapped_column(
        Integer, nullable=False, default=1, server_default="1"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )


class KnowledgeChunk(Base):
    __tablename__ = "knowledge_chunk"
    __table_args__ = (
        UniqueConstraint(
            "project_id", "artifact_version_id", "chunk_key", name="uq_search_knowledge_chunk_key"
        ),
        CheckConstraint("chunk_index >= 0", name="ck_search_knowledge_chunk_index"),
        {"schema": "search"},
    )

    knowledge_chunk_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.project.project_id", ondelete="RESTRICT"),
        nullable=False,
    )
    change_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("core.change.change_id", ondelete="RESTRICT"), nullable=False
    )
    phase: Mapped[str] = mapped_column(Text, nullable=False)
    artifact_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.artifact.artifact_id", ondelete="RESTRICT"),
        nullable=False,
    )
    artifact_version_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.artifact_version.artifact_version_id", ondelete="RESTRICT"),
        nullable=False,
    )
    artifact_type: Mapped[str] = mapped_column(Text, nullable=False)
    title: Mapped[str | None] = mapped_column(Text)
    chunk_key: Mapped[str] = mapped_column(Text, nullable=False)
    chunk_index: Mapped[int] = mapped_column(Integer, nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    content_hash: Mapped[str] = mapped_column(Text, nullable=False)
    tags: Mapped[list[str]] = mapped_column(
        JSONB, nullable=False, default=list, server_default="[]"
    )
    metadata_json: Mapped[dict[str, object]] = mapped_column(
        JSONB, nullable=False, default=dict, server_default="{}"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class KnowledgeEmbedding(Base):
    __tablename__ = "knowledge_embedding"
    __table_args__ = (
        UniqueConstraint(
            "knowledge_chunk_id",
            "embedding_config_id",
            name="uq_search_knowledge_embedding_chunk_config",
        ),
        CheckConstraint(
            "status IN ('pending', 'indexed', 'failed', 'stale')",
            name="ck_search_knowledge_embedding_status",
        ),
        {"schema": "search"},
    )

    knowledge_embedding_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.project.project_id", ondelete="RESTRICT"),
        nullable=False,
    )
    knowledge_chunk_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("search.knowledge_chunk.knowledge_chunk_id", ondelete="CASCADE"),
        nullable=False,
    )
    embedding_config_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("search.embedding_model_config.embedding_config_id", ondelete="RESTRICT"),
        nullable=False,
    )
    embedding_vector: Mapped[list[float]] = mapped_column(
        JSONB, nullable=False, default=list, server_default="[]"
    )
    dimensions: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(
        Text, nullable=False, default="indexed", server_default="indexed"
    )
    is_stale: Mapped[bool] = mapped_column(nullable=False, default=False, server_default="false")
    provider_error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )


class EmbeddingJob(Base):
    __tablename__ = "embedding_job"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending', 'running', 'indexed', 'failed', 'stale')",
            name="ck_search_embedding_job_status",
        ),
        CheckConstraint("attempts >= 0", name="ck_search_embedding_job_attempts"),
        {"schema": "search"},
    )

    embedding_job_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.project.project_id", ondelete="RESTRICT"),
        nullable=False,
    )
    change_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("core.change.change_id", ondelete="RESTRICT"), nullable=False
    )
    phase: Mapped[str] = mapped_column(Text, nullable=False)
    artifact_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.artifact.artifact_id", ondelete="RESTRICT"),
        nullable=False,
    )
    artifact_version_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.artifact_version.artifact_version_id", ondelete="RESTRICT"),
        nullable=False,
    )
    knowledge_chunk_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("search.knowledge_chunk.knowledge_chunk_id", ondelete="CASCADE"),
        nullable=False,
    )
    embedding_config_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("search.embedding_model_config.embedding_config_id", ondelete="SET NULL"),
    )
    chunk_index: Mapped[int] = mapped_column(Integer, nullable=False)
    current_version: Mapped[int] = mapped_column(
        Integer, nullable=False, default=1, server_default="1"
    )
    status: Mapped[EmbeddingJobStatus] = mapped_column(
        Text, nullable=False, default="pending", server_default="pending"
    )
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    error_code: Mapped[str | None] = mapped_column(Text)
    message: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )
