"""Create baseline logical schemas.

Revision ID: 20260706_0001
Revises:
Create Date: 2026-07-06
"""

from collections.abc import Sequence

from alembic import op

from mcp_sdd.db.schemas import BASELINE_SCHEMAS

revision: str = "20260706_0001"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    for schema in BASELINE_SCHEMAS:
        op.execute(_create_schema_statement(schema))


def downgrade() -> None:
    for schema in reversed(BASELINE_SCHEMAS):
        op.execute(_drop_schema_statement(schema))


def _create_schema_statement(schema: str) -> str:
    return f"CREATE SCHEMA IF NOT EXISTS {_quote_identifier(schema)}"


def _drop_schema_statement(schema: str) -> str:
    return f"DROP SCHEMA IF EXISTS {_quote_identifier(schema)}"


def _quote_identifier(identifier: str) -> str:
    if identifier not in BASELINE_SCHEMAS:
        raise ValueError(f"Unknown baseline schema: {identifier}")
    return f'"{identifier}"'
