"""Persist the trusted host's execution snapshot scope.

Revision ID: 20261201_0022
Revises: 20261201_0021
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "20261201_0022"
down_revision = "20261201_0021"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "execution_run",
        sa.Column("snapshot_paths", JSONB, nullable=False, server_default="[]"),
        schema="tasks",
    )


def downgrade():
    op.drop_column("execution_run", "snapshot_paths", schema="tasks")
