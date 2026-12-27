"""SQLAlchemy repositories for domain-facing tools."""

from mcp_sdd.db.repositories.core import SqlAlchemyCoreRepository
from mcp_sdd.db.repositories.design_task import SqlAlchemyDesignTaskRepository
from mcp_sdd.db.repositories.governance import SqlAlchemyGovernanceRepository
from mcp_sdd.db.repositories.search_embedding import SqlAlchemySearchEmbeddingRepository
from mcp_sdd.db.repositories.spec import SqlAlchemySpecRepository
from mcp_sdd.db.repositories.verify_archive import SqlAlchemyVerifyArchiveRepository

__all__ = [
    "SqlAlchemyCoreRepository",
    "SqlAlchemySpecRepository",
    "SqlAlchemyDesignTaskRepository",
    "SqlAlchemySearchEmbeddingRepository",
    "SqlAlchemyGovernanceRepository",
    "SqlAlchemyVerifyArchiveRepository",
]
