"""Fail closed when the scheduler is configured with a shared/elevated DB role."""

from sqlalchemy import text
from sqlalchemy.engine import make_url

from mcp_sdd.config import get_settings


def verify_execution_access(session):
    runtime = make_url(get_settings().database_url)
    row = session.execute(
        text("""
        SELECT current_user, current_database(),
               r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls,
               EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                       WHERE c.relowner=r.oid AND n.nspname IN ('core','spec','tasks','verify'))
        FROM pg_roles r WHERE r.rolname=current_user
    """)
    ).one()
    if row[0] == runtime.username or row[1] != runtime.database or row[2] or row[3]:
        raise ValueError("Scheduler requires a dedicated, non-owner, non-elevated host DB role")
    if not runtime.username:
        raise ValueError("MCP connection must name its dedicated runtime role explicitly")
    for table in (
        "core.human_validation_event",
        "tasks.execution_run",
        "verify.execution_receipt",
        "verify.final_candidate",
        "verify.test_preparation",
        "verify.test_preparation_evidence",
    ):
        permissions = session.execute(
            text("""
            SELECT has_table_privilege(current_user, :table, 'INSERT'),
                   has_table_privilege(:mcp, :table, 'INSERT'),
                   has_table_privilege(:mcp, :table, 'UPDATE'),
                   has_table_privilege(:mcp, :table, 'DELETE')
        """),
            {"table": table, "mcp": runtime.username},
        ).one()
        if tuple(permissions) != (True, False, False, False):
            raise ValueError("Scheduler/MCP database privilege separation is not configured")
    return {"host_role": row[0], "mcp_role": runtime.username, "database": row[1]}
