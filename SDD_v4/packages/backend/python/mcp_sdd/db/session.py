from collections.abc import Callable, Iterator
from contextlib import contextmanager

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import NullPool

from mcp_sdd.config import Settings, get_settings


def create_engine_from_settings(settings: Settings | None = None, *, pooled: bool = True) -> Engine:
    resolved = settings or get_settings()
    options = {} if pooled else {"poolclass": NullPool}
    return create_engine(resolved.database_url, pool_pre_ping=True, **options)


def create_session_factory(engine: Engine | None = None) -> sessionmaker[Session]:
    resolved_engine = engine or create_engine_from_settings()
    return sessionmaker(
        bind=resolved_engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )


@contextmanager
def session_scope(factory: sessionmaker[Session] | None = None) -> Iterator[Session]:
    """Run a composed write in one commit-or-rollback transaction."""
    resolved_factory = factory or create_session_factory()
    session = resolved_factory()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


@contextmanager
def transaction_scope(session: Session) -> Iterator[Session]:
    """Group related ORM writes without allowing a valid partial commit."""

    try:
        with session.begin():
            yield session
    except Exception:
        session.rollback()
        raise


def run_atomically(session: Session, operation: Callable[[Session], object]) -> object:
    """Execute a composite persistence operation as one transaction."""

    with transaction_scope(session):
        return operation(session)


def run_repository_atomically(
    repository: object,
    operation: Callable[[], object],
) -> object:
    """Run a repository write in its caller-owned SQLAlchemy transaction.

    SQLAlchemy sessions autobegin when a project is resolved, so an API tool
    may already have an active transaction before the composite write starts.
    Reuse that transaction instead of opening a nested commit boundary. Fake
    repositories used by contract tests do not expose a session and are
    executed directly for backwards compatibility.
    """

    session = getattr(repository, "session", None)
    if session is None or not callable(getattr(session, "in_transaction", None)):
        return operation()
    if session.in_transaction():
        try:
            return operation()
        except Exception:
            session.rollback()
            raise
    return run_atomically(session, lambda _: operation())
