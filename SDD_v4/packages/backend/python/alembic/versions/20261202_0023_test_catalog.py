"""Add versioned test proposals, without changing execution policy.

Revision ID: 20261202_0023
Revises: 20261201_0022
"""

from alembic import op

revision = "20261202_0023"
down_revision = "20261201_0022"
branch_labels = None
depends_on = None


def upgrade():
    op.execute(
        """
CREATE TABLE verify.test_definition (
    test_id UUID NOT NULL, 
    task_id UUID NOT NULL, 
    test_key TEXT NOT NULL, 
    PRIMARY KEY (test_id),
    CONSTRAINT ck_test_definition_key CHECK (length(trim(test_key)) > 0), 
    CONSTRAINT uq_test_definition_task_key UNIQUE (task_id, test_key), 
    FOREIGN KEY(task_id) REFERENCES tasks.task (task_id) ON DELETE RESTRICT
)
    """
    )
    op.execute(
        """
CREATE TABLE verify.test_revision (
    test_revision_id UUID NOT NULL, 
    test_id UUID NOT NULL, 
    revision INTEGER NOT NULL, 
    request_key TEXT NOT NULL, 
    content JSONB NOT NULL, 
    digest TEXT NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
    PRIMARY KEY (test_revision_id),
    CONSTRAINT ck_test_revision_positive CHECK (revision > 0), 
    CONSTRAINT uq_test_revision_number UNIQUE (test_id, revision), 
    CONSTRAINT uq_test_revision_request UNIQUE (test_id, request_key), 
    FOREIGN KEY(test_id) REFERENCES verify.test_definition (test_id) ON DELETE RESTRICT
)
    """
    )
    # All writers preserve revision history, including callers bypassing the service.
    op.execute("""CREATE FUNCTION verify.protect_test_revision() RETURNS trigger
    LANGUAGE plpgsql AS $$ BEGIN
      RAISE EXCEPTION 'Test revisions are immutable';
    END $$""")
    op.execute("""CREATE TRIGGER immutable_test_revision BEFORE UPDATE OR DELETE
    ON verify.test_revision FOR EACH ROW EXECUTE FUNCTION verify.protect_test_revision()""")

    op.execute("""CREATE TRIGGER immutable_test_definition BEFORE UPDATE OR DELETE
    ON verify.test_definition FOR EACH ROW EXECUTE FUNCTION verify.protect_test_revision()""")


def downgrade():
    op.execute("DROP TABLE verify.test_revision")
    op.execute("DROP TABLE verify.test_definition")
    op.execute("DROP FUNCTION verify.protect_test_revision()")
