"""Database health checks used before enabling write-capable tools."""

from dataclasses import dataclass

from sqlalchemy import Engine, text
from sqlalchemy.exc import SQLAlchemyError

from mcp_sdd.config import Settings
from mcp_sdd.db.session import create_engine_from_settings


@dataclass(frozen=True)
class DatabaseHealth:
    ok: bool
    message: str


def check_database_connection(
    settings: Settings | None = None,
    engine: Engine | None = None,
) -> DatabaseHealth:
    """Run an isolated PostgreSQL connectivity check from explicit configuration."""

    connectable = engine or create_engine_from_settings(settings)
    try:
        with connectable.connect() as connection:
            connection.execute(text("SELECT 1"))
    except SQLAlchemyError as exc:
        return DatabaseHealth(ok=False, message=f"Database connection failed: {exc}")

    finally:
        if engine is None:
            connectable.dispose()

    return DatabaseHealth(ok=True, message="Database connection healthy")
