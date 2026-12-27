"""Core schema ORM models."""

import uuid
from datetime import datetime
from typing import Literal

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Integer, Text, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from mcp_sdd.db.base import Base

ProjectStatus = Literal["active", "archived", "disabled"]
ArtifactStatus = Literal["draft", "active", "superseded", "archived"]
RelationStatus = Literal["active", "deprecated"]
AuditResult = Literal["success", "failure"]
ChangePhaseStatus = Literal["not_started", "in_progress", "blocked", "completed", "superseded"]
ChangeStatus = Literal["draft", "active", "blocked", "completed", "archived"]


class Change(Base):
    """Project-scoped SDD change and lifecycle root."""

    __tablename__ = "change"
    __table_args__ = (
        UniqueConstraint("project_id", "change_key", name="uq_core_change_key"),
        CheckConstraint(
            "status IN ('draft', 'active', 'blocked', 'completed', 'archived')",
            name="ck_core_change_status",
        ),
        {"schema": "core"},
    )

    change_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.project.project_id", ondelete="RESTRICT"),
        nullable=False,
    )
    change_key: Mapped[str] = mapped_column(Text, nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    objective: Mapped[str | None] = mapped_column(Text)
    status: Mapped[ChangeStatus] = mapped_column(Text, nullable=False, default="draft")
    current_version: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class Project(Base):
    """Canonical owner for all project-scoped MCP-SDD knowledge."""

    __tablename__ = "project"
    __table_args__ = (
        UniqueConstraint("name", name="uq_core_project_name"),
        UniqueConstraint("local_path", name="uq_core_project_local_path"),
        CheckConstraint(
            "status IN ('active', 'archived', 'disabled')",
            name="ck_core_project_status",
        ),
        {"schema": "core"},
    )

    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    name: Mapped[str] = mapped_column(Text, nullable=False)
    local_path: Mapped[str] = mapped_column(Text, nullable=False)
    gitlab_repository_url: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[ProjectStatus] = mapped_column(Text, nullable=False, default="active")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class ProjectContext(Base):
    """Structured project context for low-token phase retrieval."""

    __tablename__ = "project_context"
    __table_args__ = {"schema": "core"}

    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.project.project_id", ondelete="CASCADE"),
        primary_key=True,
    )
    summary: Mapped[str | None] = mapped_column(Text)
    repository_root: Mapped[str | None] = mapped_column(Text)
    sdd_root: Mapped[str | None] = mapped_column(Text)
    metadata_json: Mapped[dict[str, object]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default="{}",
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class TestingCapability(Base):
    """Cached testing commands and mode for a project."""

    __tablename__ = "testing_capability"
    __table_args__ = {"schema": "core"}

    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.project.project_id", ondelete="CASCADE"),
        primary_key=True,
    )
    test_command: Mapped[str | None] = mapped_column(Text)
    lint_command: Mapped[str | None] = mapped_column(Text)
    migration_command: Mapped[str | None] = mapped_column(Text)
    strict_tdd: Mapped[bool] = mapped_column(
        nullable=False,
        default=False,
        server_default="false",
    )
    metadata_json: Mapped[dict[str, object]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default="{}",
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class Artifact(Base):
    """Current canonical pointer for a project-owned knowledge artifact."""

    __tablename__ = "artifact"
    __table_args__ = (
        UniqueConstraint("project_id", "artifact_key", name="uq_core_artifact_project_key"),
        CheckConstraint(
            "status IN ('draft', 'active', 'superseded', 'archived')",
            name="ck_core_artifact_status",
        ),
        {"schema": "core"},
    )

    artifact_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.project.project_id", ondelete="RESTRICT"),
        nullable=False,
    )
    artifact_key: Mapped[str] = mapped_column(Text, nullable=False)
    artifact_type: Mapped[str] = mapped_column(Text, nullable=False)
    phase: Mapped[str | None] = mapped_column(Text)
    status: Mapped[ArtifactStatus] = mapped_column(Text, nullable=False, default="draft")
    current_version: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class ArtifactVersion(Base):
    """Immutable historical version for a project-owned artifact."""

    __tablename__ = "artifact_version"
    __table_args__ = (
        UniqueConstraint(
            "artifact_id",
            "version_number",
            name="uq_core_artifact_version_number",
        ),
        CheckConstraint("version_number > 0", name="ck_core_artifact_version_positive"),
        {"schema": "core"},
    )

    artifact_version_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    artifact_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.artifact.artifact_id", ondelete="RESTRICT"),
        nullable=False,
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.project.project_id", ondelete="RESTRICT"),
        nullable=False,
    )
    version_number: Mapped[int] = mapped_column(Integer, nullable=False)
    content_hash: Mapped[str] = mapped_column(Text, nullable=False)
    payload_json: Mapped[dict[str, object]] = mapped_column(JSONB, nullable=False)
    author: Mapped[str | None] = mapped_column(Text)
    agent: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )


class IdempotencyRecord(Base):
    """Permanent write replay record scoped by project, tool, and idempotency key."""

    __tablename__ = "idempotency_record"
    __table_args__ = (
        UniqueConstraint(
            "project_id",
            "tool_name",
            "idempotency_key",
            name="uq_core_idempotency_scope",
        ),
        CheckConstraint("idempotency_key <> ''", name="ck_core_idempotency_key_not_empty"),
        CheckConstraint("payload_hash <> ''", name="ck_core_idempotency_payload_hash_not_empty"),
        {"schema": "core"},
    )

    idempotency_record_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.project.project_id", ondelete="RESTRICT"),
        nullable=False,
    )
    tool_name: Mapped[str] = mapped_column(Text, nullable=False)
    idempotency_key: Mapped[str] = mapped_column(Text, nullable=False)
    payload_hash: Mapped[str] = mapped_column(Text, nullable=False)
    payload_json: Mapped[dict[str, object]] = mapped_column(JSONB, nullable=False)
    response_envelope: Mapped[dict[str, object]] = mapped_column(JSONB, nullable=False)
    artifact_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.artifact.artifact_id", ondelete="SET NULL"),
    )
    current_version: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )


class Relation(Base):
    """Typed traceability edge between artifacts inside one project."""

    __tablename__ = "relation"
    __table_args__ = (
        CheckConstraint(
            "status IN ('active', 'deprecated')",
            name="ck_core_relation_status",
        ),
        CheckConstraint(
            "source_artifact_id <> target_artifact_id",
            name="ck_core_relation_not_self",
        ),
        {"schema": "core"},
    )

    relation_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.project.project_id", ondelete="RESTRICT"),
        nullable=False,
    )
    source_artifact_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.artifact.artifact_id", ondelete="RESTRICT"),
        nullable=False,
    )
    target_artifact_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.artifact.artifact_id", ondelete="RESTRICT"),
        nullable=False,
    )
    relation_type: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[RelationStatus] = mapped_column(Text, nullable=False, default="active")
    justification: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )


class AuditLog(Base):
    """Append-only functional audit event for meaningful writes."""

    __tablename__ = "audit_log"
    __table_args__ = (
        CheckConstraint(
            "result IN ('success', 'failure')",
            name="ck_core_audit_log_result",
        ),
        {"schema": "core"},
    )

    audit_log_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    tool: Mapped[str] = mapped_column(Text, nullable=False)
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.project.project_id", ondelete="SET NULL"),
    )
    change_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    phase: Mapped[str | None] = mapped_column(Text)
    artifact_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.artifact.artifact_id", ondelete="SET NULL"),
    )
    artifact_version_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.artifact_version.artifact_version_id", ondelete="SET NULL"),
    )
    result: Mapped[AuditResult] = mapped_column(Text, nullable=False)
    error_code: Mapped[str | None] = mapped_column(Text)
    payload_json: Mapped[dict[str, object]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default="{}",
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )


class HumanValidationEvent(Base):
    """Auditable human or logical-human validation decision."""

    __tablename__ = "human_validation_event"
    __table_args__ = (
        CheckConstraint(
            "phase IN ('requirements', 'spec', 'tasks', 'apply', 'verify', 'archive')",
            name="ck_core_human_validation_phase",
        ),
        CheckConstraint(
            "result IN ('approved', 'rejected', 'validated')",
            name="ck_core_human_validation_result",
        ),
        {"schema": "core"},
    )

    human_validation_event_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    tool: Mapped[str] = mapped_column(Text, nullable=False)
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.project.project_id", ondelete="RESTRICT"),
        nullable=False,
    )
    change_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    phase: Mapped[str] = mapped_column(Text, nullable=False)
    artifact_ids_json: Mapped[list[str]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default="[]",
    )
    artifact_versions_json: Mapped[dict[str, int]] = mapped_column(
        JSONB, nullable=False, default=dict, server_default="{}"
    )
    actor_logical: Mapped[str] = mapped_column(Text, nullable=False)
    result: Mapped[str] = mapped_column(Text, nullable=False)
    note: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )


class ChangePhase(Base):
    """Lifecycle state for one SDD phase of a change."""

    __tablename__ = "change_phase"
    __table_args__ = (
        UniqueConstraint("project_id", "change_id", "phase", name="uq_core_change_phase"),
        CheckConstraint(
            "status IN ('not_started', 'in_progress', 'blocked', 'completed', 'superseded')",
            name="ck_core_change_phase_status",
        ),
        CheckConstraint(
            "status <> 'completed' OR output_artifacts <> '[]'::jsonb",
            name="ck_core_change_phase_completed_outputs",
        ),
        {"schema": "core"},
    )

    change_phase_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.project.project_id", ondelete="RESTRICT"),
        nullable=False,
    )
    change_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    phase: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[ChangePhaseStatus] = mapped_column(
        Text,
        nullable=False,
        default="not_started",
    )
    current_version: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    input_artifacts: Mapped[list[dict[str, object]]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default="[]",
    )
    output_artifacts: Mapped[list[dict[str, object]]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default="[]",
    )
    blocking_reason: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )
