"""Versioned test proposals. These records never authorize execution or closure."""

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Integer, Text, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from mcp_sdd.db.base import Base


class TestDefinition(Base):
    __test__ = False
    __tablename__ = "test_definition"
    __table_args__ = (
        CheckConstraint("length(trim(test_key)) > 0", name="ck_test_definition_key"),
        UniqueConstraint("task_id", "test_key", name="uq_test_definition_task_key"),
        {"schema": "verify"},
    )

    test_id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True, default=uuid.uuid4)
    task_id: Mapped[uuid.UUID] = mapped_column(
        UUID, ForeignKey("tasks.task.task_id", ondelete="RESTRICT"), nullable=False
    )
    test_key: Mapped[str] = mapped_column(Text, nullable=False)


class TestRevision(Base):
    __test__ = False
    __tablename__ = "test_revision"
    __table_args__ = (
        CheckConstraint("revision > 0", name="ck_test_revision_positive"),
        UniqueConstraint("test_id", "revision", name="uq_test_revision_number"),
        UniqueConstraint("test_id", "request_key", name="uq_test_revision_request"),
        {"schema": "verify"},
    )

    test_revision_id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True, default=uuid.uuid4)
    test_id: Mapped[uuid.UUID] = mapped_column(
        UUID, ForeignKey("verify.test_definition.test_id", ondelete="RESTRICT"), nullable=False
    )
    revision: Mapped[int] = mapped_column(Integer, nullable=False)
    request_key: Mapped[str] = mapped_column(Text, nullable=False)
    content: Mapped[dict] = mapped_column(JSONB, nullable=False)
    digest: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
