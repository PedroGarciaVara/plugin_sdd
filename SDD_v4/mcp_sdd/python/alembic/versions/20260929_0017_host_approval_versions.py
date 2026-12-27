"""Versioned human decisions for requirements and final validation.

Revision ID: 20260929_0017
Revises: 20260717_0016
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "20260929_0017"
down_revision: str | None = "20260717_0016"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "verification_report",
        sa.Column("current_version", sa.Integer(), nullable=False, server_default="1"),
        schema="verify",
    )
    op.add_column(
        "human_validation_event",
        sa.Column(
            "artifact_versions_json", postgresql.JSONB(), nullable=False, server_default="{}"
        ),
        schema="core",
    )
    op.drop_constraint("ck_core_human_validation_phase", "human_validation_event", schema="core")
    op.create_check_constraint(
        "ck_core_human_validation_phase", "human_validation_event",
        "phase IN ('requirements', 'spec', 'tasks', 'apply', 'verify', 'archive')",
        schema="core",
    )


def downgrade() -> None:
    op.drop_column("verification_report", "current_version", schema="verify")
    op.drop_constraint("ck_core_human_validation_phase", "human_validation_event", schema="core")
    op.create_check_constraint(
        "ck_core_human_validation_phase", "human_validation_event",
        "phase IN ('spec', 'tasks', 'apply', 'verify', 'archive')",
        schema="core",
    )
    op.drop_column("human_validation_event", "artifact_versions_json", schema="core")
