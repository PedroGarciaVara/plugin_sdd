"""Durable trusted-host runs, fenced reservations, receipts and candidates.

Revision ID: 20261023_0019
Revises: 20261001_0018
"""

from alembic import op

revision = "20261023_0019"
down_revision = "20261001_0018"
branch_labels = None
depends_on = None


def upgrade():
    op.execute(
        """
CREATE TABLE tasks.execution_run (
    run_id UUID NOT NULL, 
    project_id UUID NOT NULL, 
    change_id UUID NOT NULL, 
    workspace TEXT NOT NULL, 
    configuration_digest TEXT NOT NULL, 
    status TEXT NOT NULL, 
    owner TEXT, 
    lease_until TIMESTAMP WITH TIME ZONE, 
    active_task_id UUID, 
    fence INTEGER NOT NULL, 
    attempts INTEGER NOT NULL, 
    reason TEXT, 
    events JSONB DEFAULT '[]' NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
    PRIMARY KEY (run_id), 
    CONSTRAINT uq_execution_change UNIQUE (change_id), 
    FOREIGN KEY(project_id) REFERENCES core.project (project_id), 
    FOREIGN KEY(change_id) REFERENCES core.change (change_id)
)
    """
    )
    op.execute(
        """
CREATE TABLE verify.execution_receipt (
    receipt_id UUID NOT NULL, 
    run_id UUID NOT NULL, 
    project_id UUID NOT NULL, 
    change_id UUID NOT NULL, 
    task_id UUID NOT NULL, 
    fence INTEGER NOT NULL, 
    content JSONB NOT NULL, 
    digest TEXT NOT NULL, 
    PRIMARY KEY (receipt_id), 
    FOREIGN KEY(run_id) REFERENCES tasks.execution_run (run_id), 
    FOREIGN KEY(task_id) REFERENCES tasks.task (task_id)
)
    """
    )
    op.execute(
        """
CREATE TABLE verify.final_candidate (
    candidate_id UUID NOT NULL, 
    project_id UUID NOT NULL, 
    change_id UUID NOT NULL, 
    report_id UUID NOT NULL, 
    content JSONB NOT NULL, 
    digest TEXT NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
    PRIMARY KEY (candidate_id), 
    FOREIGN KEY(report_id) REFERENCES verify.verification_report (verification_report_id)
)
    """
    )


def downgrade():
    op.execute("DROP TABLE verify.final_candidate")
    op.execute("DROP TABLE verify.execution_receipt")
    op.execute("DROP TABLE tasks.execution_run")
