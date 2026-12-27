"""Decisions schema ORM models."""

import uuid
from typing import Literal

from sqlalchemy import CheckConstraint, ForeignKey, Integer, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from mcp_sdd.db.base import Base

DecisionStatus = Literal["proposed", "accepted", "superseded", "rejected"]
RiskStatus = Literal["open", "mitigated", "accepted", "closed"]


class ArchitectureDecision(Base):
    __tablename__ = "architecture_decision"
    __table_args__ = (
        UniqueConstraint(
            "project_id",
            "change_id",
            "decision_key",
            name="uq_decisions_architecture_decision_key",
        ),
        CheckConstraint(
            "status IN ('proposed', 'accepted', 'superseded', 'rejected')",
            name="ck_decisions_architecture_decision_status",
        ),
        {"schema": "decisions"},
    )

    architecture_decision_id: Mapped[uuid.UUID] = mapped_column(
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
    decision_key: Mapped[str] = mapped_column(Text, nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    context: Mapped[str] = mapped_column(Text, nullable=False)
    decision: Mapped[str] = mapped_column(Text, nullable=False)
    consequences: Mapped[str | None] = mapped_column(Text)
    status: Mapped[DecisionStatus] = mapped_column(Text, nullable=False, default="proposed")
    current_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)


class DesignComponent(Base):
    __tablename__ = "design_component"
    __table_args__ = (
        UniqueConstraint(
            "project_id",
            "change_id",
            "component_key",
            name="uq_decisions_design_component_key",
        ),
        {"schema": "decisions"},
    )

    design_component_id: Mapped[uuid.UUID] = mapped_column(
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
    component_key: Mapped[str] = mapped_column(Text, nullable=False)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    responsibility: Mapped[str] = mapped_column(Text, nullable=False)
    interfaces_json: Mapped[dict[str, object]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default="{}",
    )


class DesignConstraint(Base):
    __tablename__ = "design_constraint"
    __table_args__ = (
        UniqueConstraint(
            "project_id",
            "change_id",
            "constraint_key",
            name="uq_decisions_design_constraint_key",
        ),
        {"schema": "decisions"},
    )

    design_constraint_id: Mapped[uuid.UUID] = mapped_column(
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
    constraint_key: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    rationale: Mapped[str | None] = mapped_column(Text)
    enforcement_level: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class Risk(Base):
    __tablename__ = "risk"
    __table_args__ = (
        UniqueConstraint(
            "project_id",
            "change_id",
            "risk_key",
            name="uq_decisions_risk_key",
        ),
        CheckConstraint(
            "status IN ('open', 'mitigated', 'accepted', 'closed')",
            name="ck_decisions_risk_status",
        ),
        {"schema": "decisions"},
    )

    risk_id: Mapped[uuid.UUID] = mapped_column(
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
    risk_key: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    impact: Mapped[str] = mapped_column(Text, nullable=False)
    likelihood: Mapped[str | None] = mapped_column(Text)
    mitigation: Mapped[str | None] = mapped_column(Text)
    status: Mapped[RiskStatus] = mapped_column(Text, nullable=False, default="open")
