"""Add optimistic-lock versions to mutable spec and design entities."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260717_0015"
down_revision: str | None = "20260717_0014"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    for table, schema in (
        ("change_proposal", "spec"),
        ("requirement", "spec"),
        ("architecture_decision", "decisions"),
    ):
        op.add_column(
            table,
            sa.Column("current_version", sa.Integer(), nullable=False, server_default="1"),
            schema=schema,
        )


def downgrade() -> None:
    for table, schema in (
        ("architecture_decision", "decisions"),
        ("requirement", "spec"),
        ("change_proposal", "spec"),
    ):
        op.drop_column(table, "current_version", schema=schema)
