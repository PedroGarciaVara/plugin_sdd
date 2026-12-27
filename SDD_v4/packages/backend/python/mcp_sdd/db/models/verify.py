"""Verify schema ORM models."""

import uuid
from datetime import datetime
from typing import Literal

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Integer, Text, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from mcp_sdd.db.base import Base

VerificationReportStatus = Literal["draft", "passed", "failed", "blocked"]
FindingType = Literal["non_conformity", "observation", "amendment"]
FindingSeverity = Literal["critical", "high", "medium", "low", "info"]
FindingStatus = Literal["open", "resolved", "accepted", "false_positive"]
EvidenceStatus = Literal["passed", "failed", "inconclusive"]
ArchiveStatus = Literal["archived", "blocked"]


class VerificationReport(Base):
    __tablename__ = "verification_report"
    __table_args__ = (
        UniqueConstraint(
            "project_id",
            "change_id",
            "report_key",
            name="uq_verify_verification_report_key",
        ),
        CheckConstraint(
            "status IN ('draft', 'passed', 'failed', 'blocked')",
            name="ck_verify_verification_report_status",
        ),
        {"schema": "verify"},
    )

    verification_report_id: Mapped[uuid.UUID] = mapped_column(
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
    task_plan_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("tasks.task_plan.task_plan_id", ondelete="SET NULL"),
    )
    report_key: Mapped[str] = mapped_column(Text, nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[VerificationReportStatus] = mapped_column(
        Text,
        nullable=False,
        default="draft",
    )
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    current_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    verified_by: Mapped[str | None] = mapped_column(Text)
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
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Finding(Base):
    __tablename__ = "finding"
    __table_args__ = (
        UniqueConstraint(
            "verification_report_id",
            "finding_key",
            name="uq_verify_finding_key",
        ),
        CheckConstraint(
            "severity IN ('critical', 'high', 'medium', 'low', 'info')",
            name="ck_verify_finding_severity",
        ),
        CheckConstraint(
            "status IN ('open', 'resolved', 'accepted', 'false_positive')",
            name="ck_verify_finding_status",
        ),
        CheckConstraint(
            "finding_type IN ('non_conformity', 'observation', 'amendment')",
            name="ck_verify_finding_type",
        ),
        {"schema": "verify"},
    )

    finding_id: Mapped[uuid.UUID] = mapped_column(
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
    verification_report_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("verify.verification_report.verification_report_id", ondelete="CASCADE"),
        nullable=False,
    )
    task_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("tasks.task.task_id", ondelete="SET NULL"),
    )
    verification_step_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("tasks.verification_step.verification_step_id", ondelete="SET NULL"),
    )
    finding_key: Mapped[str] = mapped_column(Text, nullable=False)
    finding_type: Mapped[FindingType] = mapped_column(
        Text,
        nullable=False,
        default="non_conformity",
    )
    title: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    severity: Mapped[FindingSeverity] = mapped_column(Text, nullable=False, default="medium")
    status: Mapped[FindingStatus] = mapped_column(Text, nullable=False, default="open")
    remediation: Mapped[str | None] = mapped_column(Text)
    rule_key: Mapped[str | None] = mapped_column(Text)
    check_key: Mapped[str | None] = mapped_column(Text)
    linked_artifact_ids: Mapped[list[str]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default="[]",
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Evidence(Base):
    __tablename__ = "evidence"
    __table_args__ = (
        UniqueConstraint(
            "verification_report_id",
            "evidence_key",
            name="uq_verify_evidence_key",
        ),
        CheckConstraint(
            "status IN ('passed', 'failed', 'inconclusive')",
            name="ck_verify_evidence_status",
        ),
        {"schema": "verify"},
    )

    evidence_id: Mapped[uuid.UUID] = mapped_column(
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
    verification_report_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("verify.verification_report.verification_report_id", ondelete="CASCADE"),
        nullable=False,
    )
    finding_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("verify.finding.finding_id", ondelete="SET NULL"),
    )
    task_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("tasks.task.task_id", ondelete="SET NULL"),
    )
    verification_step_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("tasks.verification_step.verification_step_id", ondelete="SET NULL"),
    )
    evidence_key: Mapped[str] = mapped_column(Text, nullable=False)
    evidence_type: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[EvidenceStatus] = mapped_column(Text, nullable=False)
    content_json: Mapped[dict[str, object]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default="{}",
    )
    recorded_by: Mapped[str | None] = mapped_column(Text)
    recorded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )


class ArchiveRecord(Base):
    __tablename__ = "archive_record"
    __table_args__ = (
        UniqueConstraint("project_id", "change_id", name="uq_verify_archive_record_change"),
        CheckConstraint(
            "status IN ('archived', 'blocked')",
            name="ck_verify_archive_record_status",
        ),
        {"schema": "verify"},
    )

    archive_record_id: Mapped[uuid.UUID] = mapped_column(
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
    verification_report_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("verify.verification_report.verification_report_id", ondelete="SET NULL"),
    )
    status: Mapped[ArchiveStatus] = mapped_column(Text, nullable=False, default="archived")
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    archived_by: Mapped[str | None] = mapped_column(Text)
    archive_metadata_json: Mapped[dict[str, object]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default="{}",
    )
    archived_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
