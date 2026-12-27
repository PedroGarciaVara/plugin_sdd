"""One writer per workspace and immutable trusted evidence.

Revision ID: 20261023_0020
Revises: 20261023_0019
"""
from alembic import op

revision = "20261023_0020"
down_revision = "20261023_0019"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""CREATE UNIQUE INDEX uq_execution_workspace_writer
        ON tasks.execution_run(workspace)
        WHERE status = 'running' OR active_task_id IS NOT NULL""")
    op.execute("""ALTER TABLE tasks.execution_run ADD CONSTRAINT ck_execution_state
        CHECK (status IN ('running','blocked','completed') AND fence >= 0 AND attempts >= 0
        AND (active_task_id IS NULL OR (owner IS NOT NULL AND lease_until IS NOT NULL)))""")
    op.execute("""CREATE FUNCTION verify.reject_trusted_evidence_mutation()
        RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
          RAISE EXCEPTION 'Trusted evidence is immutable';
        END $$""")
    for table in ("execution_receipt", "final_candidate"):
        op.execute(f"""CREATE TRIGGER immutable_trusted_evidence
            BEFORE UPDATE OR DELETE ON verify.{table}
            FOR EACH ROW EXECUTE FUNCTION verify.reject_trusted_evidence_mutation()""")


def downgrade():
    for table in ("execution_receipt", "final_candidate"):
        op.execute(f"DROP TRIGGER immutable_trusted_evidence ON verify.{table}")
    op.execute("DROP FUNCTION verify.reject_trusted_evidence_mutation()")
    op.execute("ALTER TABLE tasks.execution_run DROP CONSTRAINT ck_execution_state")
    op.execute("DROP INDEX tasks.uq_execution_workspace_writer")
