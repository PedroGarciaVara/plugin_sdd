"""Provision separate PostgreSQL runtime roles for MCP and the trusted host.

Run as the non-runtime role that owns MCP-SDD schemas and tables (normally the
Alembic migration role). Runtime role credentials are managed out of band.
"""

from __future__ import annotations

import argparse
import os
import re

import psycopg
from psycopg import sql
from sqlalchemy.engine import make_url

from mcp_sdd.db.schemas import BASELINE_SCHEMAS

_ROLE_PATTERN = re.compile(r"^[a-zA-Z_][a-zA-Z0-9_]{0,62}$")
_EVENT_TABLE = "human_validation_event"


def _validate_role_names(mcp_role: str, host_role: str) -> None:
    for role in (mcp_role, host_role):
        if not _ROLE_PATTERN.fullmatch(role):
            raise ValueError(f"Invalid PostgreSQL role name: {role!r}")
    if mcp_role == host_role:
        raise ValueError("MCP and host must use distinct PostgreSQL roles")


def provision_privileges(
    connection: psycopg.Connection,
    *,
    mcp_role: str = "mcp_sdd_mcp",
    host_role: str = "mcp_sdd_host",
) -> None:
    """Apply runtime ACLs using the current migration/object-owner account.

    This function does not create passwords, change ownership, or grant role
    membership. It intentionally fails when either runtime role owns an
    application object or is a member of another role, since ACL revokes cannot
    constrain owners or privileges inherited through another role.
    """

    _validate_role_names(mcp_role, host_role)
    current_user = connection.info.user
    if current_user in {mcp_role, host_role}:
        raise ValueError("Run privilege provisioning as the migration/object owner")

    with connection.cursor() as cursor:
        cursor.execute(
            """
            SELECT rolname FROM pg_roles
            WHERE rolname = ANY(%s) AND (rolsuper OR rolcreatedb OR rolcreaterole
                                         OR rolreplication OR rolbypassrls)
            """,
            ([mcp_role, host_role],),
        )
        unsafe_roles = [row[0] for row in cursor.fetchall()]
        if unsafe_roles:
            raise RuntimeError(f"Runtime roles have elevated attributes: {unsafe_roles}")

        cursor.execute(
            """
            SELECT DISTINCT runtime.rolname
            FROM pg_roles AS runtime
            JOIN pg_auth_members AS membership
              ON membership.member = runtime.oid OR membership.roleid = runtime.oid
            WHERE runtime.rolname = ANY(%s)
            """,
            ([mcp_role, host_role],),
        )
        members = [row[0] for row in cursor.fetchall()]
        if members:
            raise RuntimeError(
                f"Runtime roles must have no role memberships in either direction: {members}"
            )

        cursor.execute(
            """
            SELECT DISTINCT runtime.rolname
            FROM pg_roles AS runtime
            JOIN pg_class AS relation ON relation.relowner = runtime.oid
            JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
            WHERE runtime.rolname = ANY(%s) AND namespace.nspname = ANY(%s)
            UNION
            SELECT DISTINCT runtime.rolname
            FROM pg_roles AS runtime
            JOIN pg_namespace AS namespace ON namespace.nspowner = runtime.oid
            WHERE runtime.rolname = ANY(%s) AND namespace.nspname = ANY(%s)
            UNION
            SELECT DISTINCT runtime.rolname
            FROM pg_roles AS runtime
            JOIN pg_proc AS function ON function.proowner = runtime.oid
            JOIN pg_namespace AS namespace ON namespace.oid = function.pronamespace
            WHERE runtime.rolname = ANY(%s) AND namespace.nspname = ANY(%s)
            """,
            (
                [mcp_role, host_role],
                list(BASELINE_SCHEMAS),
                [mcp_role, host_role],
                list(BASELINE_SCHEMAS),
                [mcp_role, host_role],
                list(BASELINE_SCHEMAS),
            ),
        )
        owners = [row[0] for row in cursor.fetchall()]
        if owners:
            raise RuntimeError(f"Runtime roles must not own MCP-SDD objects: {owners}")

        role_options = (
            "LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS"
        )
        for role_name in (mcp_role, host_role):
            if _role_missing(cursor, role_name):
                cursor.execute(
                    sql.SQL("CREATE ROLE {} " + role_options).format(sql.Identifier(role_name))
                )
            else:
                cursor.execute(
                    "SELECT rolcanlogin, rolinherit FROM pg_roles WHERE rolname = %s", (role_name,)
                )
                if cursor.fetchone() != (True, False):
                    raise RuntimeError(
                        "Existing runtime roles must use LOGIN NOINHERIT; ask an administrator"
                    )

        mcp = sql.Identifier(mcp_role)
        host = sql.Identifier(host_role)
        owner = sql.Identifier(current_user)
        cursor.execute("SELECT current_database()")
        database_name = cursor.fetchone()[0]
        cursor.execute(
            sql.SQL("GRANT CONNECT ON DATABASE {} TO {}, {}").format(
                sql.Identifier(database_name), mcp, host
            )
        )
        # Schema-specific REVOKE cannot cancel a privilege granted globally
        # in default privileges, so clear those first.
        cursor.execute(
            sql.SQL(
                "ALTER DEFAULT PRIVILEGES FOR ROLE {} REVOKE ALL ON TABLES FROM PUBLIC, {}, {}"
            ).format(owner, mcp, host)
        )
        cursor.execute(
            sql.SQL(
                "ALTER DEFAULT PRIVILEGES FOR ROLE {} REVOKE ALL ON SEQUENCES FROM PUBLIC, {}, {}"
            ).format(owner, mcp, host)
        )
        cursor.execute(
            sql.SQL(
                "ALTER DEFAULT PRIVILEGES FOR ROLE {} "
                "REVOKE EXECUTE ON ROUTINES FROM PUBLIC, {}, {}"
            ).format(owner, mcp, host)
        )

        cursor.execute(
            "SELECT pg_get_serial_sequence('core.human_validation_event', "
            "'human_validation_event_id')::regclass::oid"
        )
        event_sequence_row = cursor.fetchone()
        event_sequence_oid = event_sequence_row[0] if event_sequence_row else None
        for schema_name in BASELINE_SCHEMAS:
            schema = sql.Identifier(schema_name)
            cursor.execute(
                sql.SQL("REVOKE CREATE ON SCHEMA {} FROM PUBLIC, {}, {}").format(schema, mcp, host)
            )
            cursor.execute(sql.SQL("GRANT USAGE ON SCHEMA {} TO {}, {}").format(schema, mcp, host))
            cursor.execute(
                sql.SQL(
                    "REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA {} FROM PUBLIC, {}, {}"
                ).format(schema, mcp, host)
            )
            cursor.execute(
                sql.SQL(
                    "GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA {} TO {}"
                ).format(schema, host)
            )
            cursor.execute(
                sql.SQL(
                    "GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA {} TO {}"
                ).format(schema, mcp)
            )
            cursor.execute(
                sql.SQL("REVOKE ALL PRIVILEGES ON TABLE {}.{} FROM PUBLIC, {}").format(
                    sql.Identifier("core"), sql.Identifier(_EVENT_TABLE), mcp
                )
            )
            cursor.execute(
                sql.SQL("GRANT SELECT ON TABLE {}.{} TO {}").format(
                    sql.Identifier("core"), sql.Identifier(_EVENT_TABLE), mcp
                )
            )
            cursor.execute(
                sql.SQL("GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE {}.{} TO {}").format(
                    sql.Identifier("core"), sql.Identifier(_EVENT_TABLE), host
                )
            )
            cursor.execute(
                sql.SQL(
                    "REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA {} FROM PUBLIC, {}, {}"
                ).format(schema, mcp, host)
            )
            cursor.execute(
                """SELECT sequence.oid, sequence.relname
                   FROM pg_class AS sequence
                   JOIN pg_namespace AS namespace ON namespace.oid = sequence.relnamespace
                   WHERE sequence.relkind = 'S' AND namespace.nspname = %s""",
                (schema_name,),
            )
            for sequence_oid, sequence_name in cursor.fetchall():
                sequence_object = sql.SQL("{}.{}").format(schema, sql.Identifier(sequence_name))
                cursor.execute(
                    sql.SQL("GRANT USAGE, SELECT, UPDATE ON SEQUENCE {} TO {}").format(
                        sequence_object, host
                    )
                )
                if sequence_oid != event_sequence_oid:
                    cursor.execute(
                        sql.SQL("GRANT USAGE, SELECT, UPDATE ON SEQUENCE {} TO {}").format(
                            sequence_object, mcp
                        )
                    )
            cursor.execute(
                sql.SQL("REVOKE EXECUTE ON ALL ROUTINES IN SCHEMA {} FROM PUBLIC, {}, {}").format(
                    schema, mcp, host
                )
            )

            # Future tables get read-only MCP access by default. Re-run this
            # provisioner after migrations to grant CRUD on newly created
            # ordinary tables while keeping this event table read-only.
            cursor.execute(
                sql.SQL(
                    "ALTER DEFAULT PRIVILEGES FOR ROLE {} IN SCHEMA {} "
                    "REVOKE ALL ON TABLES FROM PUBLIC, {}, {}"
                ).format(owner, schema, mcp, host)
            )
            cursor.execute(
                sql.SQL(
                    "ALTER DEFAULT PRIVILEGES FOR ROLE {} IN SCHEMA {} "
                    "REVOKE ALL ON SEQUENCES FROM PUBLIC, {}, {}"
                ).format(owner, schema, mcp, host)
            )
            cursor.execute(
                sql.SQL(
                    "ALTER DEFAULT PRIVILEGES FOR ROLE {} IN SCHEMA {} GRANT SELECT ON TABLES TO {}"
                ).format(owner, schema, mcp)
            )
            cursor.execute(
                sql.SQL(
                    "ALTER DEFAULT PRIVILEGES FOR ROLE {} IN SCHEMA {} "
                    "GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO {}"
                ).format(owner, schema, host)
            )
            cursor.execute(
                sql.SQL(
                    "ALTER DEFAULT PRIVILEGES FOR ROLE {} IN SCHEMA {} "
                    "REVOKE EXECUTE ON ROUTINES FROM PUBLIC, {}, {}"
                ).format(owner, schema, mcp, host)
            )

        cursor.execute("SELECT to_regclass('public.alembic_version')")
        if cursor.fetchone()[0] is not None:
            cursor.execute(
                sql.SQL("GRANT SELECT ON public.alembic_version TO {}, {}").format(mcp, host)
            )

        # Host-owned control/evidence must never become writable through MCP.
        for schema_name, table_name in (
            ("tasks", "execution_run"),
            ("verify", "execution_receipt"),
            ("verify", "final_candidate"),
            ("verify", "test_preparation"),
            ("verify", "test_preparation_evidence"),
        ):
            cursor.execute("SELECT to_regclass(%s)", (f"{schema_name}.{table_name}",))
            if cursor.fetchone()[0] is not None:
                cursor.execute(
                    sql.SQL("REVOKE ALL ON TABLE {}.{} FROM PUBLIC, {}").format(
                        sql.Identifier(schema_name), sql.Identifier(table_name), mcp
                    )
                )
                cursor.execute(
                    sql.SQL("GRANT SELECT ON TABLE {}.{} TO {}").format(
                        sql.Identifier(schema_name), sql.Identifier(table_name), mcp
                    )
                )
        for table_name in ("execution_receipt", "final_candidate", "test_preparation_evidence"):
            cursor.execute("SELECT to_regclass(%s)", (f"verify.{table_name}",))
            if cursor.fetchone()[0] is not None:
                cursor.execute(
                    sql.SQL("REVOKE UPDATE, DELETE ON verify.{} FROM {}").format(
                        sql.Identifier(table_name), host
                    )
                )

        cursor.execute(
            """SELECT namespace.nspname, routine.proname
               FROM pg_proc AS routine
               JOIN pg_namespace AS namespace ON namespace.oid = routine.pronamespace
               WHERE routine.prosecdef
                 AND has_function_privilege(%s, routine.oid, 'EXECUTE')
                 AND namespace.nspname <> 'information_schema'
                 AND left(namespace.nspname, 3) <> 'pg_'""",
            (mcp_role,),
        )
        exposed_definers = cursor.fetchall()
        if exposed_definers:
            raise RuntimeError(
                "MCP can execute SECURITY DEFINER routines outside the protected ACL set: "
                f"{exposed_definers}"
            )


def _role_missing(cursor: psycopg.Cursor, role: str) -> bool:
    cursor.execute("SELECT NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = %s)", (role,))
    return bool(cursor.fetchone()[0])


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--database-url-env",
        default="DATABASE_URL",
        help="environment variable containing the migration-role connection URL",
    )
    parser.add_argument("--mcp-role", default=os.getenv("MCP_SDD_MCP_ROLE", "mcp_sdd_mcp"))
    parser.add_argument("--host-role", default=os.getenv("MCP_SDD_HOST_ROLE", "mcp_sdd_host"))
    args = parser.parse_args()
    database_url = os.getenv(args.database_url_env)
    if not database_url:
        parser.error(f"Set {args.database_url_env} to the migration-role database URL")
    url = make_url(database_url)
    if url.get_backend_name() != "postgresql":
        parser.error("Privilege provisioning requires PostgreSQL")
    connection_url = url.set(drivername="postgresql").render_as_string(hide_password=False)
    with psycopg.connect(connection_url) as conn:
        provision_privileges(conn, mcp_role=args.mcp_role, host_role=args.host_role)
    print(
        "PostgreSQL privileges provisioned for MCP role "
        f"{args.mcp_role!r} and host role {args.host_role!r}."
    )


if __name__ == "__main__":
    main()
