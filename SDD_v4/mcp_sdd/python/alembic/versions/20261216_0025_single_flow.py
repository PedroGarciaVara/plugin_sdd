"""Persist logical-flow associations, effective keys, aliases, and lineage.

Revision ID: 20261216_0025
Revises: 20261208_0024
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "20261216_0025"
down_revision: str | None = "20261208_0024"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_index(
        "uq_core_change_project_change",
        "change",
        ["project_id", "change_id"],
        unique=True,
        schema="core",
    )
    op.create_index(
        "uq_core_artifact_project_artifact",
        "artifact",
        ["project_id", "artifact_id"],
        unique=True,
        schema="core",
    )

    op.create_table(
        "logical_flow",
        sa.Column(
            "flow_id",
            postgresql.UUID(as_uuid=True),
            nullable=False,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("canonical_change_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["core.project.project_id"],
            name="fk_core_logical_flow_project",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["project_id", "canonical_change_id"],
            ["core.change.project_id", "core.change.change_id"],
            name="fk_core_logical_flow_canonical_change",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("flow_id", name="pk_core_logical_flow"),
        sa.UniqueConstraint("project_id", "flow_id", name="uq_core_logical_flow_project_id"),
        sa.UniqueConstraint(
            "project_id",
            "canonical_change_id",
            name="uq_core_logical_flow_canonical_change",
        ),
        sa.UniqueConstraint(
            "project_id",
            "flow_id",
            "canonical_change_id",
            name="uq_core_logical_flow_canonical_association",
        ),
        schema="core",
    )

    op.create_table(
        "logical_flow_association",
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("change_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("flow_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            "associated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(
            ["project_id", "change_id"],
            ["core.change.project_id", "core.change.change_id"],
            name="fk_core_logical_flow_association_change",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["project_id", "flow_id"],
            ["core.logical_flow.project_id", "core.logical_flow.flow_id"],
            name="fk_core_logical_flow_association_flow",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint(
            "project_id",
            "change_id",
            name="pk_core_logical_flow_association",
        ),
        sa.UniqueConstraint(
            "project_id",
            "flow_id",
            "change_id",
            name="uq_core_logical_flow_association_flow_change",
        ),
        schema="core",
    )

    op.create_foreign_key(
        "fk_core_logical_flow_canonical_association",
        "logical_flow",
        "logical_flow_association",
        ["project_id", "flow_id", "canonical_change_id"],
        ["project_id", "flow_id", "change_id"],
        source_schema="core",
        referent_schema="core",
        ondelete="RESTRICT",
        deferrable=True,
        initially="DEFERRED",
    )

    op.create_table(
        "logical_flow_effective_key",
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("effective_key", sa.Text(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint(
            "length(btrim(effective_key)) > 0",
            name="ck_core_logical_flow_effective_key_not_empty",
        ),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["core.project.project_id"],
            name="fk_core_logical_flow_effective_key_project",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint(
            "project_id",
            "effective_key",
            name="pk_core_logical_flow_effective_key",
        ),
        schema="core",
    )

    op.create_table(
        "logical_flow_alias",
        sa.Column(
            "alias_id",
            postgresql.UUID(as_uuid=True),
            nullable=False,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("change_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("original_key", sa.Text(), nullable=False),
        sa.Column("artifact_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("effective_key", sa.Text(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint(
            "length(btrim(original_key)) > 0",
            name="ck_core_logical_flow_alias_original_not_empty",
        ),
        sa.ForeignKeyConstraint(
            ["project_id", "artifact_id"],
            ["core.artifact.project_id", "core.artifact.artifact_id"],
            name="fk_core_logical_flow_alias_artifact",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["project_id", "change_id"],
            ["core.change.project_id", "core.change.change_id"],
            name="fk_core_logical_flow_alias_change",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["project_id", "effective_key"],
            [
                "core.logical_flow_effective_key.project_id",
                "core.logical_flow_effective_key.effective_key",
            ],
            name="fk_core_logical_flow_alias_effective_key",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("alias_id", name="pk_core_logical_flow_alias"),
        sa.UniqueConstraint(
            "project_id",
            "change_id",
            "original_key",
            "artifact_id",
            name="uq_core_logical_flow_alias_source",
        ),
        schema="core",
    )

    op.create_table(
        "logical_flow_history",
        sa.Column(
            "history_id",
            postgresql.UUID(as_uuid=True),
            nullable=False,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("source_change_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("destination_change_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("identifier_map", postgresql.JSONB(), nullable=False),
        sa.Column(
            "recorded_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint(
            "jsonb_typeof(identifier_map) = 'object'",
            name="ck_core_logical_flow_history_identifier_map_object",
        ),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["core.project.project_id"],
            name="fk_core_logical_flow_history_project",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["project_id", "destination_change_id"],
            ["core.change.project_id", "core.change.change_id"],
            name="fk_core_logical_flow_history_destination",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["project_id", "source_change_id"],
            ["core.change.project_id", "core.change.change_id"],
            name="fk_core_logical_flow_history_source",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("history_id", name="pk_core_logical_flow_history"),
        schema="core",
    )

    op.execute(
        """
CREATE FUNCTION core.protect_logical_flow_history() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Logical flow lineage history is immutable';
END
$$
"""
    )
    op.execute(
        """
CREATE TRIGGER immutable_logical_flow_history
BEFORE UPDATE OR DELETE ON core.logical_flow_history
FOR EACH ROW EXECUTE FUNCTION core.protect_logical_flow_history()
"""
    )


def downgrade() -> None:
    op.execute(
        "DROP TRIGGER immutable_logical_flow_history ON core.logical_flow_history"
    )
    op.drop_table("logical_flow_history", schema="core")
    op.drop_table("logical_flow_alias", schema="core")
    op.drop_table("logical_flow_effective_key", schema="core")
    op.drop_constraint(
        "fk_core_logical_flow_canonical_association",
        "logical_flow",
        schema="core",
        type_="foreignkey",
    )
    op.drop_table("logical_flow_association", schema="core")
    op.drop_table("logical_flow", schema="core")
    op.execute("DROP FUNCTION core.protect_logical_flow_history()")
    op.drop_index("uq_core_artifact_project_artifact", table_name="artifact", schema="core")
    op.drop_index("uq_core_change_project_change", table_name="change", schema="core")
