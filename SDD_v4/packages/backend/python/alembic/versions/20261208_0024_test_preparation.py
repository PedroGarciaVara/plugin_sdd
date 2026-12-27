"""Private host test preparation reservations and immutable evidence.

Revision ID: 20261208_0024
Revises: 20261202_0023
"""
from alembic import op

revision = "20261208_0024"
down_revision = "20261202_0023"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""CREATE TABLE verify.test_preparation (
      preparation_id UUID PRIMARY KEY,
      task_id UUID NOT NULL REFERENCES tasks.task(task_id) ON DELETE RESTRICT,
      generation INTEGER NOT NULL,
      status TEXT NOT NULL,
      owner TEXT NOT NULL,
      lease_until TIMESTAMPTZ NOT NULL,
      workspace TEXT NOT NULL,
      configuration_digest TEXT NOT NULL,
      catalog_digest TEXT NOT NULL,
      revisions JSONB NOT NULL,
      reason TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      CONSTRAINT uq_test_preparation_generation UNIQUE (task_id, generation),
      CONSTRAINT ck_test_preparation_generation CHECK (generation > 0),
      CONSTRAINT ck_test_preparation_status CHECK (status IN ('generating','prepared','blocked'))
    )""")
    op.execute("""CREATE TABLE verify.test_preparation_evidence (
      preparation_id UUID PRIMARY KEY REFERENCES verify.test_preparation(preparation_id)
        ON DELETE RESTRICT,
      content JSONB NOT NULL,
      digest TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )""")
    op.execute("""CREATE TRIGGER immutable_test_preparation_evidence BEFORE UPDATE OR DELETE
      ON verify.test_preparation_evidence FOR EACH ROW
      EXECUTE FUNCTION verify.protect_test_revision()""")
    op.execute("""CREATE FUNCTION verify.protect_test_preparation() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN
        IF TG_OP = 'DELETE' OR OLD.status <> 'generating' THEN
          RAISE EXCEPTION 'Terminal test preparations are immutable';
        END IF;
        IF (to_jsonb(OLD) - 'lease_until' - 'status' - 'reason') IS DISTINCT FROM
           (to_jsonb(NEW) - 'lease_until' - 'status' - 'reason') THEN
          RAISE EXCEPTION 'Test preparation reservation identity is immutable';
        END IF;
        RETURN NEW;
      END $$""")
    op.execute("""CREATE TRIGGER protect_test_preparation BEFORE UPDATE OR DELETE
      ON verify.test_preparation FOR EACH ROW
      EXECUTE FUNCTION verify.protect_test_preparation()""")


def downgrade():
    op.execute("DROP TABLE verify.test_preparation_evidence")
    op.execute("DROP TABLE verify.test_preparation")
    op.execute("DROP FUNCTION verify.protect_test_preparation()")
