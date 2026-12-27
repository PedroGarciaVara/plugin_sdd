"""Task validation lifecycle and explicit rejection rationale.

Revision ID: 20261201_0021
Revises: 20261023_0020
"""

from alembic import op
import sqlalchemy as sa

revision = "20261201_0021"
down_revision = "20261023_0020"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("task", sa.Column("rejection_reason", sa.Text()), schema="tasks")
    op.execute("ALTER TABLE tasks.task DROP CONSTRAINT ck_tasks_task_status")
    op.execute("""ALTER TABLE tasks.task ADD CONSTRAINT ck_tasks_task_status CHECK
        (status IN ('draft','ready','in_progress','blocked','pending_validation',
                    'done','test_failed','rejected','skipped'))""")
    op.execute("""ALTER TABLE tasks.task ADD CONSTRAINT ck_task_rejection_reason CHECK
        (status <> 'rejected' OR length(trim(rejection_reason)) > 0
         AND rejection_reason IS NOT NULL)""")


def downgrade():
    op.execute(
        "UPDATE tasks.task SET status='blocked' WHERE status IN ('pending_validation','test_failed','rejected')"
    )
    op.execute("ALTER TABLE tasks.task DROP CONSTRAINT ck_task_rejection_reason")
    op.execute("ALTER TABLE tasks.task DROP CONSTRAINT ck_tasks_task_status")
    op.execute("""ALTER TABLE tasks.task ADD CONSTRAINT ck_tasks_task_status CHECK
        (status IN ('draft','ready','in_progress','blocked','done','skipped'))""")
    op.drop_column("task", "rejection_reason", schema="tasks")
