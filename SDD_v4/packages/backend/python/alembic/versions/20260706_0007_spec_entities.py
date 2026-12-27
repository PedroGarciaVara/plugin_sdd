"""Create spec phase entities.

Revision ID: 20260706_0007
Revises: 20260706_0006
Create Date: 2026-07-06
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "20260706_0007"
down_revision: str | None = "20260706_0006"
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
        "change_proposal",
        _uuid_pk("change_proposal_id"),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("change_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("objective", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False, server_default="draft"),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint(
            "status IN ('draft', 'approved', 'rejected')",
            name="ck_spec_change_proposal_status",
        ),
        _project_fk("fk_spec_change_proposal_project"),
        sa.PrimaryKeyConstraint("change_proposal_id", name="pk_spec_change_proposal"),
        sa.UniqueConstraint("project_id", "change_id", name="uq_spec_change_proposal_change"),
        schema="spec",
    )
    op.create_table(
        "requirement",
        _uuid_pk("requirement_id"),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("change_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("requirement_key", sa.Text(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        _project_fk("fk_spec_requirement_project"),
        sa.PrimaryKeyConstraint("requirement_id", name="pk_spec_requirement"),
        sa.UniqueConstraint(
            "project_id",
            "change_id",
            "requirement_key",
            name="uq_spec_requirement_key",
        ),
        schema="spec",
    )
    op.create_table(
        "specification",
        _uuid_pk("specification_id"),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("change_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("spec_key", sa.Text(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False, server_default="draft"),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("metadata_json", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.CheckConstraint(
            "status IN ('draft', 'approved', 'rejected')",
            name="ck_spec_specification_status",
        ),
        _project_fk("fk_spec_specification_project"),
        sa.PrimaryKeyConstraint("specification_id", name="pk_spec_specification"),
        sa.UniqueConstraint(
            "project_id",
            "change_id",
            "spec_key",
            name="uq_spec_specification_key",
        ),
        schema="spec",
    )
    op.create_table(
        "open_question",
        _uuid_pk("open_question_id"),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("change_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("question", sa.Text(), nullable=False),
        sa.Column("answer", sa.Text(), nullable=True),
        sa.Column("status", sa.Text(), nullable=False, server_default="open"),
        sa.CheckConstraint(
            "status IN ('open', 'answered', 'closed')",
            name="ck_spec_open_question_status",
        ),
        _project_fk("fk_spec_open_question_project"),
        sa.PrimaryKeyConstraint("open_question_id", name="pk_spec_open_question"),
        schema="spec",
    )
    op.create_table(
        "scope_item",
        _uuid_pk("scope_item_id"),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("change_proposal_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        _project_fk("fk_spec_scope_item_project"),
        sa.ForeignKeyConstraint(
            ["change_proposal_id"],
            ["spec.change_proposal.change_proposal_id"],
            name="fk_spec_scope_item_proposal",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("scope_item_id", name="pk_spec_scope_item"),
        schema="spec",
    )
    op.create_table(
        "non_goal",
        _uuid_pk("non_goal_id"),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("change_proposal_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        _project_fk("fk_spec_non_goal_project"),
        sa.ForeignKeyConstraint(
            ["change_proposal_id"],
            ["spec.change_proposal.change_proposal_id"],
            name="fk_spec_non_goal_proposal",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("non_goal_id", name="pk_spec_non_goal"),
        schema="spec",
    )
    op.create_table(
        "acceptance_scenario",
        _uuid_pk("acceptance_scenario_id"),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("specification_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("given_when_then", postgresql.JSONB(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False, server_default="0"),
        _project_fk("fk_spec_acceptance_scenario_project"),
        sa.ForeignKeyConstraint(
            ["specification_id"],
            ["spec.specification.specification_id"],
            name="fk_spec_acceptance_scenario_specification",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("acceptance_scenario_id", name="pk_spec_acceptance_scenario"),
        schema="spec",
    )
    op.create_table(
        "use_case",
        _uuid_pk("use_case_id"),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("specification_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        _project_fk("fk_spec_use_case_project"),
        sa.ForeignKeyConstraint(
            ["specification_id"],
            ["spec.specification.specification_id"],
            name="fk_spec_use_case_specification",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("use_case_id", name="pk_spec_use_case"),
        schema="spec",
    )
    op.create_table(
        "business_rule",
        _uuid_pk("business_rule_id"),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("specification_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("rule_key", sa.Text(), nullable=False),
        sa.Column("statement", sa.Text(), nullable=False),
        _project_fk("fk_spec_business_rule_project"),
        sa.ForeignKeyConstraint(
            ["specification_id"],
            ["spec.specification.specification_id"],
            name="fk_spec_business_rule_specification",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("business_rule_id", name="pk_spec_business_rule"),
        sa.UniqueConstraint("project_id", "rule_key", name="uq_spec_business_rule_key"),
        schema="spec",
    )


def downgrade() -> None:
    op.drop_table("business_rule", schema="spec")
    op.drop_table("use_case", schema="spec")
    op.drop_table("acceptance_scenario", schema="spec")
    op.drop_table("non_goal", schema="spec")
    op.drop_table("scope_item", schema="spec")
    op.drop_table("open_question", schema="spec")
    op.drop_table("specification", schema="spec")
    op.drop_table("requirement", schema="spec")
    op.drop_table("change_proposal", schema="spec")
