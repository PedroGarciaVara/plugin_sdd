"""Create design phase entities.

Revision ID: 20260706_0008
Revises: 20260706_0007
Create Date: 2026-07-06
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "20260706_0008"
down_revision: str | None = "20260706_0007"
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
        "architecture_decision",
        _uuid_pk("architecture_decision_id"),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("change_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("decision_key", sa.Text(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("context", sa.Text(), nullable=False),
        sa.Column("decision", sa.Text(), nullable=False),
        sa.Column("consequences", sa.Text(), nullable=True),
        sa.Column("status", sa.Text(), nullable=False, server_default="proposed"),
        sa.CheckConstraint(
            "status IN ('proposed', 'accepted', 'superseded', 'rejected')",
            name="ck_decisions_architecture_decision_status",
        ),
        _project_fk("fk_decisions_architecture_decision_project"),
        sa.PrimaryKeyConstraint(
            "architecture_decision_id",
            name="pk_decisions_architecture_decision",
        ),
        sa.UniqueConstraint(
            "project_id",
            "change_id",
            "decision_key",
            name="uq_decisions_architecture_decision_key",
        ),
        schema="decisions",
    )
    op.create_table(
        "design_component",
        _uuid_pk("design_component_id"),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("change_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("component_key", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("responsibility", sa.Text(), nullable=False),
        sa.Column("interfaces_json", postgresql.JSONB(), nullable=False, server_default="{}"),
        _project_fk("fk_decisions_design_component_project"),
        sa.PrimaryKeyConstraint("design_component_id", name="pk_decisions_design_component"),
        sa.UniqueConstraint(
            "project_id",
            "change_id",
            "component_key",
            name="uq_decisions_design_component_key",
        ),
        schema="decisions",
    )
    op.create_table(
        "design_constraint",
        _uuid_pk("design_constraint_id"),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("change_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("constraint_key", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("rationale", sa.Text(), nullable=True),
        sa.Column("enforcement_level", sa.Integer(), nullable=False, server_default="0"),
        _project_fk("fk_decisions_design_constraint_project"),
        sa.PrimaryKeyConstraint("design_constraint_id", name="pk_decisions_design_constraint"),
        sa.UniqueConstraint(
            "project_id",
            "change_id",
            "constraint_key",
            name="uq_decisions_design_constraint_key",
        ),
        schema="decisions",
    )
    op.create_table(
        "risk",
        _uuid_pk("risk_id"),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("change_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("risk_key", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("impact", sa.Text(), nullable=False),
        sa.Column("likelihood", sa.Text(), nullable=True),
        sa.Column("mitigation", sa.Text(), nullable=True),
        sa.Column("status", sa.Text(), nullable=False, server_default="open"),
        sa.CheckConstraint(
            "status IN ('open', 'mitigated', 'accepted', 'closed')",
            name="ck_decisions_risk_status",
        ),
        _project_fk("fk_decisions_risk_project"),
        sa.PrimaryKeyConstraint("risk_id", name="pk_decisions_risk"),
        sa.UniqueConstraint(
            "project_id",
            "change_id",
            "risk_key",
            name="uq_decisions_risk_key",
        ),
        schema="decisions",
    )


def downgrade() -> None:
    op.drop_table("risk", schema="decisions")
    op.drop_table("design_constraint", schema="decisions")
    op.drop_table("design_component", schema="decisions")
    op.drop_table("architecture_decision", schema="decisions")
