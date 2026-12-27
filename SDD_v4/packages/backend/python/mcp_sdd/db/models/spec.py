"""Spec schema ORM models."""

import uuid
from datetime import datetime
from typing import Literal

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Integer, Text, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from mcp_sdd.db.base import Base

ApprovalStatus = Literal["draft", "approved", "rejected"]
QuestionStatus = Literal["open", "answered", "closed"]


class ChangeProposal(Base):
    __tablename__ = "change_proposal"
    __table_args__ = (
        UniqueConstraint("project_id", "change_id", name="uq_spec_change_proposal_change"),
        CheckConstraint(
            "status IN ('draft', 'approved', 'rejected')",
            name="ck_spec_change_proposal_status",
        ),
        {"schema": "spec"},
    )

    change_proposal_id: Mapped[uuid.UUID] = mapped_column(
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
    title: Mapped[str] = mapped_column(Text, nullable=False)
    objective: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[ApprovalStatus] = mapped_column(Text, nullable=False, default="draft")
    current_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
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


class ScopeItem(Base):
    __tablename__ = "scope_item"
    __table_args__ = {"schema": "spec"}

    scope_item_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.project.project_id", ondelete="RESTRICT"),
        nullable=False,
    )
    change_proposal_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("spec.change_proposal.change_proposal_id", ondelete="CASCADE"),
        nullable=False,
    )
    description: Mapped[str] = mapped_column(Text, nullable=False)


class NonGoal(Base):
    __tablename__ = "non_goal"
    __table_args__ = {"schema": "spec"}

    non_goal_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.project.project_id", ondelete="RESTRICT"),
        nullable=False,
    )
    change_proposal_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("spec.change_proposal.change_proposal_id", ondelete="CASCADE"),
        nullable=False,
    )
    description: Mapped[str] = mapped_column(Text, nullable=False)


class OpenQuestion(Base):
    __tablename__ = "open_question"
    __table_args__ = (
        CheckConstraint(
            "status IN ('open', 'answered', 'closed')",
            name="ck_spec_open_question_status",
        ),
        {"schema": "spec"},
    )

    open_question_id: Mapped[uuid.UUID] = mapped_column(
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
    question: Mapped[str] = mapped_column(Text, nullable=False)
    answer: Mapped[str | None] = mapped_column(Text)
    status: Mapped[QuestionStatus] = mapped_column(Text, nullable=False, default="open")


class Requirement(Base):
    __tablename__ = "requirement"
    __table_args__ = (
        UniqueConstraint(
            "project_id",
            "change_id",
            "requirement_key",
            name="uq_spec_requirement_key",
        ),
        {"schema": "spec"},
    )
    requirement_id: Mapped[uuid.UUID] = mapped_column(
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
    requirement_key: Mapped[str] = mapped_column(Text, nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    current_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    __mapper_args__ = {"version_id_col": current_version}


class Specification(Base):
    __tablename__ = "specification"
    __table_args__ = (
        UniqueConstraint("project_id", "change_id", "spec_key", name="uq_spec_specification_key"),
        CheckConstraint(
            "status IN ('draft', 'approved', 'rejected')",
            name="ck_spec_specification_status",
        ),
        {"schema": "spec"},
    )
    specification_id: Mapped[uuid.UUID] = mapped_column(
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
    spec_key: Mapped[str] = mapped_column(Text, nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[ApprovalStatus] = mapped_column(Text, nullable=False, default="draft")
    text_markdown: Mapped[str] = mapped_column(Text, nullable=False, default="", server_default="")
    current_version: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    __mapper_args__ = {"version_id_col": current_version}
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    metadata_json: Mapped[dict[str, object]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default="{}",
    )


class AcceptanceScenario(Base):
    __tablename__ = "acceptance_scenario"
    __table_args__ = {"schema": "spec"}

    acceptance_scenario_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.project.project_id", ondelete="RESTRICT"),
        nullable=False,
    )
    specification_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("spec.specification.specification_id", ondelete="CASCADE"),
        nullable=False,
    )
    title: Mapped[str] = mapped_column(Text, nullable=False)
    given_when_then: Mapped[dict[str, object]] = mapped_column(JSONB, nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class UseCase(Base):
    __tablename__ = "use_case"
    __table_args__ = {"schema": "spec"}

    use_case_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.project.project_id", ondelete="RESTRICT"),
        nullable=False,
    )
    specification_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("spec.specification.specification_id", ondelete="CASCADE"),
        nullable=False,
    )
    title: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)


class BusinessRule(Base):
    __tablename__ = "business_rule"
    __table_args__ = (
        UniqueConstraint("project_id", "rule_key", name="uq_spec_business_rule_key"),
        {"schema": "spec"},
    )

    business_rule_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.project.project_id", ondelete="RESTRICT"),
        nullable=False,
    )
    specification_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("spec.specification.specification_id", ondelete="CASCADE"),
        nullable=False,
    )
    rule_key: Mapped[str] = mapped_column(Text, nullable=False)
    statement: Mapped[str] = mapped_column(Text, nullable=False)
