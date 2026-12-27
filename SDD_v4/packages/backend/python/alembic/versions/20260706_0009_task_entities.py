"""Create task and apply phase entities.

Revision ID: 20260706_0009
Revises: 20260706_0008
Create Date: 2026-07-06
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "20260706_0009"
down_revision: str | None = "20260706_0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _uuid_pk(name: str) -> sa.Column:
    return sa.Column(
        name,
        postgresql.UUID(as_uuid=True),
        nullable=False,
        server_default=sa.text("gen_random_uuid()"),
    )


def _project_fk(name: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        ["project_id"],
        ["core.project.project_id"],
        name=name,
        ondelete="RESTRICT",
    )


def upgrade() -> None:
    op.create_table(
        "task_plan",
        _uuid_pk("task_plan_id"),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("change_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("specification_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("plan_key", sa.Text(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("objective", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False, server_default="draft"),
        sa.Column("metadata_json", postgresql.JSONB(), nullable=False, server_default="{}"),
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
            "status IN ('draft', 'approved', 'active', 'blocked', 'superseded')",
            name="ck_tasks_task_plan_status",
        ),
        _project_fk("fk_tasks_task_plan_project"),
        sa.ForeignKeyConstraint(
            ["specification_id"],
            ["spec.specification.specification_id"],
            name="fk_tasks_task_plan_specification",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("task_plan_id", name="pk_tasks_task_plan"),
        sa.UniqueConstraint(
            "project_id",
            "change_id",
            "plan_key",
            name="uq_tasks_task_plan_key",
        ),
        schema="tasks",
    )
    op.create_table(
        "task",
        _uuid_pk("task_id"),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("change_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("task_plan_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("specification_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("task_key", sa.Text(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("objective", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False, server_default="draft"),
        sa.Column("input_artifacts", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("expected_outputs", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("in_scope", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("out_of_scope", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("required_skills", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("implementation_notes", sa.Text(), nullable=True),
        sa.Column("acceptance_checks", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("failure_handling", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("traceability", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("code_examples", postgresql.JSONB(), nullable=False, server_default="[]"),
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
            "status IN ('draft', 'ready', 'in_progress', 'blocked', 'done', 'skipped')",
            name="ck_tasks_task_status",
        ),
        sa.CheckConstraint(
            "status <> 'ready' OR ("
            "jsonb_array_length(input_artifacts) > 0 "
            "AND jsonb_array_length(expected_outputs) > 0 "
            "AND jsonb_array_length(acceptance_checks) > 0 "
            "AND jsonb_array_length(traceability) > 0"
            ")",
            name="ck_tasks_task_ready_contract",
        ),
        _project_fk("fk_tasks_task_project"),
        sa.ForeignKeyConstraint(
            ["task_plan_id"],
            ["tasks.task_plan.task_plan_id"],
            name="fk_tasks_task_plan",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["specification_id"],
            ["spec.specification.specification_id"],
            name="fk_tasks_task_specification",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("task_id", name="pk_tasks_task"),
        sa.UniqueConstraint(
            "task_plan_id",
            "task_key",
            name="uq_tasks_task_plan_task_key",
        ),
        schema="tasks",
    )
    op.create_table(
        "subtask",
        _uuid_pk("subtask_id"),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("task_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("subtask_key", sa.Text(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("objective", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False, server_default="draft"),
        sa.Column("position", sa.Integer(), nullable=False, server_default="0"),
        sa.CheckConstraint(
            "status IN ('draft', 'ready', 'in_progress', 'blocked', 'done', 'skipped')",
            name="ck_tasks_subtask_status",
        ),
        _project_fk("fk_tasks_subtask_project"),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["tasks.task.task_id"],
            name="fk_tasks_subtask_task",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("subtask_id", name="pk_tasks_subtask"),
        sa.UniqueConstraint("task_id", "subtask_key", name="uq_tasks_subtask_key"),
        schema="tasks",
    )
    op.create_table(
        "task_dependency",
        _uuid_pk("task_dependency_id"),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("task_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("depends_on_task_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("dependency_type", sa.Text(), nullable=False, server_default="blocks"),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.CheckConstraint("task_id <> depends_on_task_id", name="ck_tasks_dependency_not_self"),
        _project_fk("fk_tasks_task_dependency_project"),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["tasks.task.task_id"],
            name="fk_tasks_task_dependency_task",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["depends_on_task_id"],
            ["tasks.task.task_id"],
            name="fk_tasks_task_dependency_depends_on",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("task_dependency_id", name="pk_tasks_task_dependency"),
        sa.UniqueConstraint(
            "task_id",
            "depends_on_task_id",
            "dependency_type",
            name="uq_tasks_task_dependency",
        ),
        schema="tasks",
    )
    op.create_table(
        "task_context",
        _uuid_pk("task_context_id"),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("task_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("context_type", sa.Text(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("content_json", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("source_artifact_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("position", sa.Integer(), nullable=False, server_default="0"),
        _project_fk("fk_tasks_task_context_project"),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["tasks.task.task_id"],
            name="fk_tasks_task_context_task",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["source_artifact_id"],
            ["core.artifact.artifact_id"],
            name="fk_tasks_task_context_artifact",
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("task_context_id", name="pk_tasks_task_context"),
        schema="tasks",
    )
    op.create_table(
        "verification_step",
        _uuid_pk("verification_step_id"),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("task_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("step_key", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("command", sa.Text(), nullable=True),
        sa.Column("expected_result", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False, server_default="pending"),
        sa.Column("evidence_json", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.CheckConstraint(
            "status IN ('pending', 'passed', 'failed', 'skipped')",
            name="ck_tasks_verification_step_status",
        ),
        _project_fk("fk_tasks_verification_step_project"),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["tasks.task.task_id"],
            name="fk_tasks_verification_step_task",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("verification_step_id", name="pk_tasks_verification_step"),
        sa.UniqueConstraint("task_id", "step_key", name="uq_tasks_verification_step_key"),
        schema="tasks",
    )
    op.create_table(
        "implementation_progress",
        _uuid_pk("implementation_progress_id"),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("change_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("task_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("status", sa.Text(), nullable=False, server_default="not_started"),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column("notes_json", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("evidence_json", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column(
            "recorded_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint(
            "status IN ('not_started', 'in_progress', 'blocked', 'done')",
            name="ck_tasks_implementation_progress_status",
        ),
        _project_fk("fk_tasks_implementation_progress_project"),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["tasks.task.task_id"],
            name="fk_tasks_implementation_progress_task",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint(
            "implementation_progress_id",
            name="pk_tasks_implementation_progress",
        ),
        schema="tasks",
    )


def downgrade() -> None:
    op.drop_table("implementation_progress", schema="tasks")
    op.drop_table("verification_step", schema="tasks")
    op.drop_table("task_context", schema="tasks")
    op.drop_table("task_dependency", schema="tasks")
    op.drop_table("subtask", schema="tasks")
    op.drop_table("task", schema="tasks")
    op.drop_table("task_plan", schema="tasks")
