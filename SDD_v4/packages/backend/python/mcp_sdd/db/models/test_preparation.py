"""Private host reservations and immutable executable-test preparation evidence."""

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Integer, Text, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from mcp_sdd.db.base import Base


class TestPreparation(Base):
    __test__ = False
    __tablename__ = "test_preparation"
    __table_args__ = (
        UniqueConstraint("task_id", "generation", name="uq_test_preparation_generation"),
        CheckConstraint("generation > 0", name="ck_test_preparation_generation"),
        CheckConstraint("status IN ('generating', 'prepared', 'blocked')",
                        name="ck_test_preparation_status"),
        {"schema": "verify"},
    )

    preparation_id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True, default=uuid.uuid4)
    task_id: Mapped[uuid.UUID] = mapped_column(
        UUID, ForeignKey("tasks.task.task_id", ondelete="RESTRICT"), nullable=False
    )
    generation: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    owner: Mapped[str] = mapped_column(Text, nullable=False)
    lease_until: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    workspace: Mapped[str] = mapped_column(Text, nullable=False)
    configuration_digest: Mapped[str] = mapped_column(Text, nullable=False)
    catalog_digest: Mapped[str] = mapped_column(Text, nullable=False)
    revisions: Mapped[list] = mapped_column(JSONB, nullable=False)
    reason: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class TestPreparationEvidence(Base):
    __test__ = False
    __tablename__ = "test_preparation_evidence"
    __table_args__ = {"schema": "verify"}

    preparation_id: Mapped[uuid.UUID] = mapped_column(
        UUID, ForeignKey("verify.test_preparation.preparation_id", ondelete="RESTRICT"),
        primary_key=True,
    )
    content: Mapped[dict] = mapped_column(JSONB, nullable=False)
    digest: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
