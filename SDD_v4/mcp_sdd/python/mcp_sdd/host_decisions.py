"""Trusted host-only decision boundary. Never register these methods as MCP tools.

The embedding host authenticates the person, renders the exact versioned
content, and creates this service with that identity. The model-facing MCP
server must not receive a reference to this service or the host's identity.
The caller owns the transaction; both decisions and the checked change are
locked until commit. Database roles must separately prevent the MCP process
from inserting human decision events; this Python API alone is not a DB ACL.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from mcp_sdd.db.models import (
    ArchiveRecord,
    Change,
    Finding,
    HumanValidationEvent,
    Requirement,
    VerificationReport,
)
from mcp_sdd.db.repositories.core import SqlAlchemyCoreRepository
from mcp_sdd.domain.core import DomainError
from mcp_sdd.domain.errors import (
    OPEN_CRITICAL_FINDINGS,
    VERIFY_CONTEXT_NOT_FOUND,
    VERSION_CONFLICT,
)
from mcp_sdd.final_validation import final_validation_digest, final_validation_snapshot


@dataclass(frozen=True)
class HostPrincipal:
    """Identity verified by the embedding host, never taken from a tool payload."""

    user_id: str

    def __post_init__(self) -> None:
        if not self.user_id.strip():
            raise ValueError("Authenticated host user_id is required")


class HostDecisionService(SqlAlchemyCoreRepository):
    def __init__(self, session: Session, principal: HostPrincipal) -> None:
        super().__init__(session)
        self.principal = principal

    def approve_requirements(
        self,
        project_id: UUID,
        change_id: UUID,
        expected_versions: Mapping[UUID, int],
        *,
        note: str | None = None,
    ) -> UUID:
        """Approve the full, exact requirement set displayed by the host."""
        return self._record_requirements_decision(project_id, change_id, expected_versions, result="approved", note=note)

    def revoke_requirements(
        self, project_id: UUID, change_id: UUID, expected_versions: Mapping[UUID, int],
        *, note: str | None = None,
    ) -> UUID:
        """Withdraw approval without deleting the original decision or artifacts."""
        return self._record_requirements_decision(project_id, change_id, expected_versions, result="rejected", note=note)

    def _record_requirements_decision(
        self, project_id: UUID, change_id: UUID, expected_versions: Mapping[UUID, int],
        *, result: str, note: str | None,
    ) -> UUID:
        self._lock_governed_change(project_id, change_id)
        actual = {
            item.requirement_id: item.current_version
            for item in self.session.scalars(
                select(Requirement).where(
                    Requirement.project_id == project_id, Requirement.change_id == change_id
                )
            )
        }
        if not actual or actual != dict(expected_versions):
            raise DomainError(VERSION_CONFLICT, "Displayed requirements are stale or incomplete")
        event = HumanValidationEvent(
            tool="host.approve_requirements",
            project_id=project_id,
            change_id=change_id,
            phase="requirements",
            artifact_ids_json=[str(key) for key in sorted(actual)],
            artifact_versions_json={str(key): value for key, value in actual.items()},
            actor_logical=self.principal.user_id,
            result=result,
            note=note,
            created_at=datetime.now(UTC),
        )
        self.session.add(event)
        self.session.flush()
        return event.human_validation_event_id

    def accept_final_validation(
        self,
        project_id: UUID,
        change_id: UUID,
        report_id: UUID,
        *,
        expected_report_version: int,
        expected_change_version: int,
        expected_validation_digest: str,
        note: str | None = None,
    ) -> UUID:
        """Accept the passed report and current change shown by the host."""
        change: Change = self._lock_governed_change(project_id, change_id)
        # Retrying the exact accepted snapshot returns the original decision.
        if change.status == "archived":
            archive = self.session.scalar(
                select(ArchiveRecord).where(
                    ArchiveRecord.project_id == project_id,
                    ArchiveRecord.change_id == change_id,
                )
            )
            event = self.session.scalar(
                select(HumanValidationEvent)
                .where(
                    HumanValidationEvent.project_id == project_id,
                    HumanValidationEvent.change_id == change_id,
                    HumanValidationEvent.tool == "host.accept_final_validation",
                )
                .order_by(HumanValidationEvent.created_at.desc())
                .limit(1)
            )
            if (
                archive is not None
                and archive.verification_report_id == report_id
                and event is not None
                and event.actor_logical == self.principal.user_id
                and event.artifact_versions_json
                == {
                    str(report_id): expected_report_version,
                    str(change_id): expected_change_version,
                    "validation_digest": expected_validation_digest,
                }
            ):
                return event.human_validation_event_id
            raise DomainError(VERSION_CONFLICT, "Change already archived with a different snapshot")
        requirement_approval = self._require_current_requirement_approval(project_id, change_id)
        report = self.session.scalar(
            select(VerificationReport)
            .where(
                VerificationReport.project_id == project_id,
                VerificationReport.change_id == change_id,
                VerificationReport.verification_report_id == report_id,
            )
            .with_for_update()
        )
        if report is None or report.status != "passed":
            raise DomainError(VERIFY_CONTEXT_NOT_FOUND, "A passed report is required")
        if (
            report.current_version != expected_report_version
            or change.current_version != expected_change_version
            or final_validation_digest(final_validation_snapshot(self.session, report))
            != expected_validation_digest
        ):
            raise DomainError(VERSION_CONFLICT, "Displayed final validation is stale")
        from mcp_sdd.candidates import validate_candidate
        from mcp_sdd.db.models import ExecutionRun, FinalCandidate

        run = self.session.scalar(
            select(ExecutionRun).where(
                ExecutionRun.project_id == project_id,
                ExecutionRun.change_id == change_id,
            )
        )
        candidate = None
        if run is not None:
            candidate = self.session.scalar(
                select(FinalCandidate)
                .where(
                    FinalCandidate.report_id == report_id,
                )
                .order_by(FinalCandidate.created_at.desc(), FinalCandidate.candidate_id.desc())
                .limit(1)
            )
            if candidate is None:
                raise ValueError("A host candidate is required for scheduler acceptance")
            validate_candidate(self.session, candidate)
        open_critical = self.session.scalar(
            select(Finding.finding_id)
            .where(
                Finding.project_id == project_id,
                Finding.change_id == change_id,
                Finding.severity == "critical",
                Finding.status == "open",
            )
            .limit(1)
        )
        if open_critical is not None:
            raise DomainError(OPEN_CRITICAL_FINDINGS)
        event = HumanValidationEvent(
            tool="host.accept_final_validation",
            project_id=project_id,
            change_id=change_id,
            phase="archive",
            artifact_ids_json=[str(report_id), str(requirement_approval.human_validation_event_id)],
            artifact_versions_json={
                str(report_id): report.current_version,
                str(change_id): change.current_version,
                "validation_digest": expected_validation_digest,
            },
            actor_logical=self.principal.user_id,
            result="validated",
            note=note,
            created_at=datetime.now(UTC),
        )
        self.session.add(event)
        self.session.flush()
        if candidate is not None:
            from mcp_sdd.candidates import archive_candidate

            archive_candidate(self.session, candidate, self.principal.user_id)
        return event.human_validation_event_id


__all__ = ["HostDecisionService", "HostPrincipal"]
