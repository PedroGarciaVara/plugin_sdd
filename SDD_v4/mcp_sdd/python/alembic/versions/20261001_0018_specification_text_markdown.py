"""Store the canonical Markdown body of each specification.

Revision ID: 20261001_0018
Revises: 20260929_0017
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261001_0018"
down_revision: str | None = "20260929_0017"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "specification",
        sa.Column("text_markdown", sa.Text(), nullable=False, server_default=""),
        schema="spec",
    )


def downgrade() -> None:
    op.drop_column("specification", "text_markdown", schema="spec")
