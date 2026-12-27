"""Create verify and archive phase entities.

Revision ID: 20260706_0010
Revises: 20260706_0009
Create Date: 2026-07-07
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "20260706_0010"
down_revision: str | None = "20260706_0009"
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
        "verification_report",
        _uuid_pk("verification_report_id"),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("change_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("task_plan_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("report_key", sa.Text(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False, server_default="draft"),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column("verified_by", sa.Text(), nullable=True),
        sa.Column("metadata_json", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "status IN ('draft', 'passed', 'failed', 'blocked')",
            name="ck_verify_verification_report_status",
        ),
        _project_fk("fk_verify_verification_report_project"),
        sa.ForeignKeyConstraint(
            ["task_plan_id"],
            ["tasks.task_plan.task_plan_id"],
            name="fk_verify_verification_report_task_plan",
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint(
            "verification_report_id",
            name="pk_verify_verification_report",
        ),
        sa.UniqueConstraint(
            "project_id",
            "change_id",
            "report_key",
            name="uq_verify_verification_report_key",
        ),
        schema="verify",
    )
    op.create_table(
        "finding",
        _uuid_pk("finding_id"),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("change_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("verification_report_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("task_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("verification_step_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("finding_key", sa.Text(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("severity", sa.Text(), nullable=False, server_default="medium"),
        sa.Column("status", sa.Text(), nullable=False, server_default="open"),
        sa.Column("remediation", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "severity IN ('critical', 'high', 'medium', 'low', 'info')",
            name="ck_verify_finding_severity",
        ),
        sa.CheckConstraint(
            "status IN ('open', 'resolved', 'accepted', 'false_positive')",
            name="ck_verify_finding_status",
        ),
        _project_fk("fk_verify_finding_project"),
        sa.ForeignKeyConstraint(
            ["verification_report_id"],
            ["verify.verification_report.verification_report_id"],
            name="fk_verify_finding_report",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["tasks.task.task_id"],
            name="fk_verify_finding_task",
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["verification_step_id"],
            ["tasks.verification_step.verification_step_id"],
            name="fk_verify_finding_verification_step",
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("finding_id", name="pk_verify_finding"),
        sa.UniqueConstraint(
            "verification_report_id",
            "finding_key",
            name="uq_verify_finding_key",
        ),
        schema="verify",
    )
    op.create_table(
        "evidence",
        _uuid_pk("evidence_id"),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("change_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("verification_report_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("finding_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("task_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("verification_step_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("evidence_key", sa.Text(), nullable=False),
        sa.Column("evidence_type", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("content_json", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("recorded_by", sa.Text(), nullable=True),
        sa.Column(
            "recorded_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint(
            "status IN ('passed', 'failed', 'inconclusive')",
            name="ck_verify_evidence_status",
        ),
        _project_fk("fk_verify_evidence_project"),
        sa.ForeignKeyConstraint(
            ["verification_report_id"],
            ["verify.verification_report.verification_report_id"],
            name="fk_verify_evidence_report",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["finding_id"],
            ["verify.finding.finding_id"],
            name="fk_verify_evidence_finding",
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["tasks.task.task_id"],
            name="fk_verify_evidence_task",
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["verification_step_id"],
            ["tasks.verification_step.verification_step_id"],
            name="fk_verify_evidence_verification_step",
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("evidence_id", name="pk_verify_evidence"),
        sa.UniqueConstraint(
            "verification_report_id",
            "evidence_key",
            name="uq_verify_evidence_key",
        ),
        schema="verify",
    )
    op.create_table(
        "archive_record",
        _uuid_pk("archive_record_id"),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("change_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("verification_report_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("status", sa.Text(), nullable=False, server_default="archived"),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column("archived_by", sa.Text(), nullable=True),
        sa.Column(
            "archive_metadata_json",
            postgresql.JSONB(),
            nullable=False,
            server_default="{}",
        ),
        sa.Column(
            "archived_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint(
            "status IN ('archived', 'blocked')",
            name="ck_verify_archive_record_status",
        ),
        _project_fk("fk_verify_archive_record_project"),
        sa.ForeignKeyConstraint(
            ["verification_report_id"],
            ["verify.verification_report.verification_report_id"],
            name="fk_verify_archive_record_report",
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("archive_record_id", name="pk_verify_archive_record"),
        sa.UniqueConstraint(
            "project_id",
            "change_id",
            name="uq_verify_archive_record_change",
        ),
        schema="verify",
    )


def downgrade() -> None:
    op.drop_table("archive_record", schema="verify")
    op.drop_table("evidence", schema="verify")
    op.drop_table("finding", schema="verify")
    op.drop_table("verification_report", schema="verify")
