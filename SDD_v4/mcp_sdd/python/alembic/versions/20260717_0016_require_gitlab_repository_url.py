"""Require GitLab repository URL on core projects."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260717_0016"
down_revision: str | None = "20260717_0015"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.alter_column(
        "project",
        "gitlab_repository_url",
        schema="core",
        existing_type=sa.Text(),
        nullable=False,
    )


def downgrade() -> None:
    op.alter_column(
        "project",
        "gitlab_repository_url",
        schema="core",
        existing_type=sa.Text(),
        nullable=True,
    )
