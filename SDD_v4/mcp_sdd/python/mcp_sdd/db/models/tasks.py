"""Tasks schema ORM models."""

import uuid
from datetime import datetime
from typing import Literal

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Integer, Text, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from mcp_sdd.db.base import Base

PlanStatus = Literal["draft", "approved", "active", "blocked", "superseded"]
TaskStatus = Literal[
    "draft",
    "ready",
    "in_progress",
    "blocked",
    "pending_validation",
    "done",
    "test_failed",
    "rejected",
    "skipped",
]
VerificationStatus = Literal["pending", "passed", "failed", "skipped"]
ProgressStatus = Literal["not_started", "in_progress", "blocked", "done"]


class TaskPlan(Base):
    __tablename__ = "task_plan"
    __table_args__ = (
        UniqueConstraint("project_id", "change_id", "plan_key", name="uq_tasks_task_plan_key"),
        CheckConstraint(
            "status IN ('draft', 'approved', 'active', 'blocked', 'superseded')",
            name="ck_tasks_task_plan_status",
        ),
        {"schema": "tasks"},
    )

    task_plan_id: Mapped[uuid.UUID] = mapped_column(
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
    specification_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("spec.specification.specification_id", ondelete="RESTRICT"),
        nullable=False,
    )
    plan_key: Mapped[str] = mapped_column(Text, nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    objective: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[PlanStatus] = mapped_column(Text, nullable=False, default="draft")
    current_version: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    __mapper_args__ = {"version_id_col": current_version}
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


class Task(Base):
    __tablename__ = "task"
    __table_args__ = (
        UniqueConstraint(
            "task_plan_id",
            "task_key",
            name="uq_tasks_task_plan_task_key",
        ),
        CheckConstraint(
            "status IN ('draft', 'ready', 'in_progress', 'blocked', 'pending_validation', "
            "'done', 'test_failed', 'rejected', 'skipped')",
            name="ck_tasks_task_status",
        ),
        CheckConstraint(
            "status <> 'rejected' OR (rejection_reason IS NOT NULL "
            "AND length(trim(rejection_reason)) > 0)",
            name="ck_task_rejection_reason",
        ),
        CheckConstraint(
            "status <> 'ready' OR ("
            "jsonb_array_length(input_artifacts) > 0 "
            "AND jsonb_array_length(expected_outputs) > 0 "
            "AND jsonb_array_length(acceptance_checks) > 0 "
            "AND jsonb_array_length(traceability) > 0"
            ")",
            name="ck_tasks_task_ready_contract",
        ),
        {"schema": "tasks"},
    )

    task_id: Mapped[uuid.UUID] = mapped_column(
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
    task_plan_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("tasks.task_plan.task_plan_id", ondelete="CASCADE"),
        nullable=False,
    )
    specification_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("spec.specification.specification_id", ondelete="RESTRICT"),
        nullable=False,
    )
    task_key: Mapped[str] = mapped_column(Text, nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    objective: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[TaskStatus] = mapped_column(Text, nullable=False, default="draft")
    current_version: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    __mapper_args__ = {"version_id_col": current_version}
    input_artifacts: Mapped[list[dict[str, object]]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default="[]",
    )
    expected_outputs: Mapped[list[dict[str, object]]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default="[]",
    )
    in_scope: Mapped[list[str]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default="[]",
    )
    out_of_scope: Mapped[list[str]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default="[]",
    )
    required_skills: Mapped[list[str]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default="[]",
    )
    implementation_notes: Mapped[str | None] = mapped_column(Text)
    rejection_reason: Mapped[str | None] = mapped_column(Text)
    acceptance_checks: Mapped[list[str]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default="[]",
    )
    failure_handling: Mapped[list[dict[str, object]]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default="[]",
    )
    traceability: Mapped[list[dict[str, object]]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default="[]",
    )
    code_examples: Mapped[list[dict[str, object]]] = mapped_column(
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
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class Subtask(Base):
    __tablename__ = "subtask"
    __table_args__ = (
        UniqueConstraint("task_id", "subtask_key", name="uq_tasks_subtask_key"),
        CheckConstraint(
            "status IN ('draft', 'ready', 'in_progress', 'blocked', 'done', 'skipped')",
            name="ck_tasks_subtask_status",
        ),
        {"schema": "tasks"},
    )

    subtask_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.project.project_id", ondelete="RESTRICT"),
        nullable=False,
    )
    task_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("tasks.task.task_id", ondelete="CASCADE"),
        nullable=False,
    )
    subtask_key: Mapped[str] = mapped_column(Text, nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    objective: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[TaskStatus] = mapped_column(Text, nullable=False, default="draft")
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class TaskDependency(Base):
    __tablename__ = "task_dependency"
    __table_args__ = (
        UniqueConstraint(
            "task_id",
            "depends_on_task_id",
            "dependency_type",
            name="uq_tasks_task_dependency",
        ),
        CheckConstraint("task_id <> depends_on_task_id", name="ck_tasks_dependency_not_self"),
        {"schema": "tasks"},
    )

    task_dependency_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.project.project_id", ondelete="RESTRICT"),
        nullable=False,
    )
    task_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("tasks.task.task_id", ondelete="CASCADE"),
        nullable=False,
    )
    depends_on_task_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("tasks.task.task_id", ondelete="CASCADE"),
        nullable=False,
    )
    dependency_type: Mapped[str] = mapped_column(Text, nullable=False, default="blocks")
    reason: Mapped[str | None] = mapped_column(Text)


class TaskContext(Base):
    __tablename__ = "task_context"
    __table_args__ = {"schema": "tasks"}

    task_context_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.project.project_id", ondelete="RESTRICT"),
        nullable=False,
    )
    task_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("tasks.task.task_id", ondelete="CASCADE"),
        nullable=False,
    )
    context_type: Mapped[str] = mapped_column(Text, nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    content_json: Mapped[dict[str, object]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default="{}",
    )
    source_artifact_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.artifact.artifact_id", ondelete="SET NULL"),
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class VerificationStep(Base):
    __tablename__ = "verification_step"
    __table_args__ = (
        UniqueConstraint("task_id", "step_key", name="uq_tasks_verification_step_key"),
        CheckConstraint(
            "status IN ('pending', 'passed', 'failed', 'skipped')",
            name="ck_tasks_verification_step_status",
        ),
        {"schema": "tasks"},
    )

    verification_step_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("core.project.project_id", ondelete="RESTRICT"),
        nullable=False,
    )
    task_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("tasks.task.task_id", ondelete="CASCADE"),
        nullable=False,
    )
    step_key: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    command: Mapped[str | None] = mapped_column(Text)
    expected_result: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[VerificationStatus] = mapped_column(Text, nullable=False, default="pending")
    evidence_json: Mapped[dict[str, object]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default="{}",
    )


class ImplementationProgress(Base):
    __tablename__ = "implementation_progress"
    __table_args__ = (
        CheckConstraint(
            "status IN ('not_started', 'in_progress', 'blocked', 'done')",
            name="ck_tasks_implementation_progress_status",
        ),
        {"schema": "tasks"},
    )

    implementation_progress_id: Mapped[uuid.UUID] = mapped_column(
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
    task_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("tasks.task.task_id", ondelete="CASCADE"),
        nullable=False,
    )
    status: Mapped[ProgressStatus] = mapped_column(Text, nullable=False, default="not_started")
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    notes_json: Mapped[dict[str, object]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default="{}",
    )
    evidence_json: Mapped[dict[str, object]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default="{}",
    )
    recorded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
