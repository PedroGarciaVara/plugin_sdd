"""Persistence models for project-scoped logical-flow identity and lineage."""

import uuid
from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKeyConstraint,
    Index,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from mcp_sdd.db.base import Base
from mcp_sdd.db.models.core import Artifact, Change

# These indexes back composite foreign keys that enforce project ownership.
Index(
    "uq_core_change_project_change",
    Change.project_id,
    Change.change_id,
    unique=True,
)
Index(
    "uq_core_artifact_project_artifact",
    Artifact.project_id,
    Artifact.artifact_id,
    unique=True,
)


class LogicalFlow(Base):
    """A project flow rooted at an existing change, not a merged replacement."""

    __tablename__ = "logical_flow"
    __table_args__ = (
        UniqueConstraint("project_id", "flow_id", name="uq_core_logical_flow_project_id"),
        UniqueConstraint(
            "project_id",
            "canonical_change_id",
            name="uq_core_logical_flow_canonical_change",
        ),
        UniqueConstraint(
            "project_id",
            "flow_id",
            "canonical_change_id",
            name="uq_core_logical_flow_canonical_association",
        ),
        ForeignKeyConstraint(
            ["project_id", "canonical_change_id"],
            ["core.change.project_id", "core.change.change_id"],
            name="fk_core_logical_flow_canonical_change",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["project_id", "flow_id", "canonical_change_id"],
            [
                "core.logical_flow_association.project_id",
                "core.logical_flow_association.flow_id",
                "core.logical_flow_association.change_id",
            ],
            name="fk_core_logical_flow_canonical_association",
            deferrable=True,
            initially="DEFERRED",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["project_id"],
            ["core.project.project_id"],
            name="fk_core_logical_flow_project",
            ondelete="RESTRICT",
        ),
        {"schema": "core"},
    )

    flow_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    project_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    canonical_change_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )


class LogicalFlowAssociation(Base):
    """Associates an existing change with a flow while retaining its own identity."""

    __tablename__ = "logical_flow_association"
    __table_args__ = (
        ForeignKeyConstraint(
            ["project_id", "flow_id"],
            ["core.logical_flow.project_id", "core.logical_flow.flow_id"],
            name="fk_core_logical_flow_association_flow",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["project_id", "change_id"],
            ["core.change.project_id", "core.change.change_id"],
            name="fk_core_logical_flow_association_change",
            ondelete="RESTRICT",
        ),
        UniqueConstraint(
            "project_id",
            "flow_id",
            "change_id",
            name="uq_core_logical_flow_association_flow_change",
        ),
        {"schema": "core"},
    )

    project_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    change_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    flow_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    associated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )


class EffectiveFlowKey(Base):
    """An effective key reserved uniquely inside one project."""

    __tablename__ = "logical_flow_effective_key"
    __table_args__ = (
        CheckConstraint(
            "length(btrim(effective_key)) > 0",
            name="ck_core_logical_flow_effective_key_not_empty",
        ),
        ForeignKeyConstraint(
            ["project_id"],
            ["core.project.project_id"],
            name="fk_core_logical_flow_effective_key_project",
            ondelete="RESTRICT",
        ),
        {"schema": "core"},
    )

    project_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    effective_key: Mapped[str] = mapped_column(Text, primary_key=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )


class LogicalFlowAlias(Base):
    """Maps a change/artifact's original key to a project-reserved effective key."""

    __tablename__ = "logical_flow_alias"
    __table_args__ = (
        CheckConstraint(
            "length(btrim(original_key)) > 0",
            name="ck_core_logical_flow_alias_original_not_empty",
        ),
        UniqueConstraint(
            "project_id",
            "change_id",
            "original_key",
            "artifact_id",
            name="uq_core_logical_flow_alias_source",
        ),
        ForeignKeyConstraint(
            ["project_id", "change_id"],
            ["core.change.project_id", "core.change.change_id"],
            name="fk_core_logical_flow_alias_change",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["project_id", "artifact_id"],
            ["core.artifact.project_id", "core.artifact.artifact_id"],
            name="fk_core_logical_flow_alias_artifact",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["project_id", "effective_key"],
            [
                "core.logical_flow_effective_key.project_id",
                "core.logical_flow_effective_key.effective_key",
            ],
            name="fk_core_logical_flow_alias_effective_key",
            ondelete="RESTRICT",
        ),
        {"schema": "core"},
    )

    alias_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    project_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    change_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    original_key: Mapped[str] = mapped_column(Text, nullable=False)
    artifact_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    effective_key: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )


class LogicalFlowHistory(Base):
    """Immutable lineage event, including identity mappings with equal endpoints."""

    __tablename__ = "logical_flow_history"
    __table_args__ = (
        CheckConstraint(
            "jsonb_typeof(identifier_map) = 'object'",
            name="ck_core_logical_flow_history_identifier_map_object",
        ),
        ForeignKeyConstraint(
            ["project_id"],
            ["core.project.project_id"],
            name="fk_core_logical_flow_history_project",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["project_id", "source_change_id"],
            ["core.change.project_id", "core.change.change_id"],
            name="fk_core_logical_flow_history_source",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["project_id", "destination_change_id"],
            ["core.change.project_id", "core.change.change_id"],
            name="fk_core_logical_flow_history_destination",
            ondelete="RESTRICT",
        ),
        {"schema": "core"},
    )

    history_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    project_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    source_change_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    destination_change_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    identifier_map: Mapped[dict[str, str]] = mapped_column(JSONB, nullable=False)
    recorded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
