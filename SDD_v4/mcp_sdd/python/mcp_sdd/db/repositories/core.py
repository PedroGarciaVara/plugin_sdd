"""SQLAlchemy persistence for the project and change tool families.

The canonical migrations use PostgreSQL schemas, UUID, and JSONB.  The
repository therefore targets the configured PostgreSQL database; SQLite
in-memory integration is intentionally not enabled until the ORM type and
schema mappings become portable.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from uuid import UUID

from sqlalchemy import and_, select
from sqlalchemy.orm import Session

from mcp_sdd.api.change_tools import (
    ChangePhaseSummary,
    CreateChangeInput,
    CreatedChange,
    UpdateChangePhaseInput,
)
from mcp_sdd.api.contracts import (
    ArtifactReference,
    ProjectResolutionCandidate,
    ResponseEnvelope,
    StoredIdempotencyRecord,
    canonical_payload,
    canonical_payload_hash,
    idempotency_payload,
)
from mcp_sdd.api.project_tools import (
    ProjectContextSummary,
    RegisteredProject,
    RegisterProjectInput,
    TestingCapabilitySummary,
)
from mcp_sdd.db.models import (
    ArchiveRecord,
    Artifact,
    AuditLog,
    Change,
    ChangePhase,
    Finding,
    HumanValidationEvent,
    IdempotencyRecord,
    Project,
    ProjectContext,
    Requirement,
    Specification,
    TestingCapability,
    VerificationReport,
)
from mcp_sdd.domain.core import (
    SDD_PHASE_SEQUENCE,
    ChangePhaseRef,
    DomainError,
    FindingRef,
    ProjectRef,
    ensure_no_open_critical_findings,
    ensure_project_can_write,
)
from mcp_sdd.domain.errors import (
    CHANGE_NOT_FOUND,
    HUMAN_VALIDATION_REQUIRED,
    IDEMPOTENCY_CONFLICT,
    VERSION_CONFLICT,
)
from mcp_sdd.domain.services import update_change_phase as apply_change_phase
from mcp_sdd.final_validation import final_validation_digest, final_validation_snapshot


class SqlAlchemyCoreRepository:
    """Repository shared by project and change tools.

    The caller owns the session transaction.  Methods flush writes so callers
    can return canonical identifiers and let the server commit or roll back the
    complete tool operation atomically.
    """

    def __init__(self, session: Session) -> None:
        self.session = session

    def _lock_governed_change(self, project_id: UUID, change_id: UUID) -> Change:
        change = self.session.scalar(
            select(Change).where(Change.project_id == project_id, Change.change_id == change_id)
            .with_for_update()
        )
        if change is None:
            raise DomainError(CHANGE_NOT_FOUND)
        return change

    def _require_current_requirement_approval(
        self, project_id: UUID, change_id: UUID
    ) -> HumanValidationEvent:
        self._lock_governed_change(project_id, change_id)
        versions = {
            str(item.requirement_id): item.current_version
            for item in self.session.scalars(
                select(Requirement).where(
                    Requirement.project_id == project_id, Requirement.change_id == change_id
                )
            )
        }
        event = self.session.scalar(
            select(HumanValidationEvent).where(
                HumanValidationEvent.project_id == project_id,
                HumanValidationEvent.change_id == change_id,
                HumanValidationEvent.phase == "requirements",
                HumanValidationEvent.tool == "host.approve_requirements",
            ).order_by(
                HumanValidationEvent.created_at.desc(),
                HumanValidationEvent.human_validation_event_id.desc(),
            ).limit(1)
        )
        if not versions or event is None or event.result != "approved":
            raise DomainError(HUMAN_VALIDATION_REQUIRED, "Current requirements need host approval")
        if event.artifact_versions_json != versions:
            raise DomainError(HUMAN_VALIDATION_REQUIRED, "Requirement approval is stale")
        return event

    def _require_final_acceptance(
        self, project_id: UUID, change_id: UUID, report: VerificationReport
    ) -> None:
        approval = self._require_current_requirement_approval(project_id, change_id)
        change = self._lock_governed_change(project_id, change_id)
        event = self.session.scalar(
            select(HumanValidationEvent).where(
                HumanValidationEvent.project_id == project_id,
                HumanValidationEvent.change_id == change_id,
                HumanValidationEvent.phase == "archive",
                HumanValidationEvent.tool == "host.accept_final_validation",
            ).order_by(
                HumanValidationEvent.created_at.desc(),
                HumanValidationEvent.human_validation_event_id.desc(),
            ).limit(1)
        )
        expected = {
            str(report.verification_report_id): report.current_version,
            str(change.change_id): change.current_version,
            "validation_digest": final_validation_digest(
                final_validation_snapshot(self.session, report)
            ),
        }
        if (
            event is None
            or event.result != "validated"
            or event.artifact_versions_json != expected
            or set(event.artifact_ids_json) != {
                str(report.verification_report_id),
                str(approval.human_validation_event_id),
            }
        ):
            raise DomainError(HUMAN_VALIDATION_REQUIRED, "Final validation needs host acceptance")

    def register_project(self, request: RegisterProjectInput) -> RegisteredProject:
        if request.expected_version not in (None, 0):
            raise DomainError(VERSION_CONFLICT, "New projects must use expected_version 0")

        payload = idempotency_payload(
            {
                "name": request.name,
                "local_path": request.local_path,
                "gitlab_repository_url": request.gitlab_repository_url,
                "idempotency_key": request.idempotency_key,
                "expected_version": request.expected_version,
            },
            idempotency_key=request.idempotency_key or "",
        )
        if request.idempotency_key:
            replay_record = self.session.scalar(
                select(IdempotencyRecord).where(
                    IdempotencyRecord.tool_name == "register_project",
                    IdempotencyRecord.idempotency_key == request.idempotency_key.strip(),
                )
            )
            if replay_record is not None:
                if replay_record.payload_hash != canonical_payload_hash(payload):
                    raise DomainError(
                        IDEMPOTENCY_CONFLICT,
                        "The same idempotency key was used with a different payload",
                    )
                return self._registered_project_from_envelope(
                    replay_record.response_envelope
                )

        project = self.session.scalar(
            select(Project).where(
                (Project.name == request.name) | (Project.local_path == request.local_path)
            )
        )
        if project is None:
            project = Project(
                name=request.name,
                local_path=request.local_path,
                gitlab_repository_url=request.gitlab_repository_url,
                status="active",
            )
            self.session.add(project)
            self.session.flush()
            self._audit("register_project", project_id=project.project_id)
        elif request.gitlab_repository_url and (
            project.gitlab_repository_url is None
            or project.gitlab_repository_url == request.gitlab_repository_url
        ):
            project.gitlab_repository_url = request.gitlab_repository_url
            self.session.flush()

        result = self._project_result(project)
        if request.idempotency_key:
            self._save_project_idempotency(
                project=project,
                key=request.idempotency_key,
                payload=payload,
                result=result,
            )
        return result

    def find_projects(
        self,
        *,
        project_id: UUID | None = None,
        project_name: str | None = None,
        local_path: str | None = None,
        gitlab_repository_url: str | None = None,
    ) -> Sequence[ProjectResolutionCandidate]:
        filters = []
        if project_id is not None:
            filters.append(Project.project_id == project_id)
        if project_name is not None:
            filters.append(Project.name == project_name)
        if local_path is not None:
            filters.append(Project.local_path == local_path)
        if gitlab_repository_url is not None:
            filters.append(Project.gitlab_repository_url == gitlab_repository_url)
        statement = select(Project).where(and_(*filters)) if filters else select(Project)
        return [
            ProjectResolutionCandidate(
                project_id=project.project_id,
                project_name=project.name,
                local_path=project.local_path,
                gitlab_repository_url=project.gitlab_repository_url,
                current_version=1,
                status=project.status,
            )
            for project in self.session.scalars(statement)
        ]

    def get_project_context(self, project_id: UUID) -> ProjectContextSummary | None:
        context = self.session.get(ProjectContext, project_id)
        if context is None:
            return None
        return ProjectContextSummary(
            project_id=context.project_id,
            summary=context.summary,
            repository_root=context.repository_root,
            sdd_root=context.sdd_root,
        )

    def list_changes(self, project_id: UUID) -> Sequence[Mapping[str, object]]:
        return tuple(
            {
                "change_id": str(item.change_id),
                "change_key": item.change_key,
                "title": item.title,
                "status": item.status,
                "current_version": item.current_version,
            }
            for item in self.session.scalars(
                select(Change)
                .where(Change.project_id == project_id)
                .order_by(Change.created_at.desc(), Change.change_id)
            )
        )

    def get_testing_capability(self, project_id: UUID) -> TestingCapabilitySummary | None:
        capability = self.session.get(TestingCapability, project_id)
        if capability is None:
            return None
        return TestingCapabilitySummary(
            project_id=capability.project_id,
            test_command=capability.test_command,
            lint_command=capability.lint_command,
            migration_command=capability.migration_command,
            strict_tdd=capability.strict_tdd,
        )

    def create_change(self, project_id: UUID, request: CreateChangeInput) -> CreatedChange:
        project = self.session.get(Project, project_id)
        ensure_project_can_write(
            None
            if project is None
            else ProjectRef(project_id=project.project_id, status=project.status)
        )
        change = self.session.scalar(
            select(Change).where(
                Change.project_id == project_id,
                Change.change_key == request.change_key,
            )
        )
        if change is None:
            change = Change(
                project_id=project_id,
                change_key=request.change_key,
                title=request.title,
                objective=request.objective,
                status="draft",
                current_version=1,
            )
            self.session.add(change)
            self.session.flush()
            for phase in SDD_PHASE_SEQUENCE:
                self.session.add(
                    ChangePhase(
                        project_id=project_id,
                        change_id=change.change_id,
                        phase=phase,
                        status="not_started",
                        current_version=0,
                        input_artifacts=[],
                        output_artifacts=[],
                    )
                )
            self.session.flush()
            self._audit(
                "create_change",
                project_id=project_id,
                change_id=change.change_id,
            )
        return CreatedChange(
            project_id=change.project_id,
            change_id=change.change_id,
            change_key=change.change_key,
            title=change.title,
            current_version=change.current_version,
        )

    def update_change_phase(
        self,
        project_id: UUID,
        request: UpdateChangePhaseInput,
    ) -> ChangePhaseSummary:
        phase = self.session.scalar(
            select(ChangePhase).where(
                ChangePhase.project_id == project_id,
                ChangePhase.change_id == request.change_id,
                ChangePhase.phase == request.phase,
            )
        )
        if phase is None:
            raise DomainError(CHANGE_NOT_FOUND, "Change or phase does not exist in the project")
        if request.phase in SDD_PHASE_SEQUENCE[3:] and request.status in {
            "in_progress", "completed"
        }:
            self._require_current_requirement_approval(project_id, request.change_id)
        if request.phase == "archive" and request.status == "completed":
            archive = self.session.scalar(
                select(ArchiveRecord).where(
                    ArchiveRecord.project_id == project_id,
                    ArchiveRecord.change_id == request.change_id,
                    ArchiveRecord.status == "archived",
                )
            )
            if archive is None:
                raise DomainError(HUMAN_VALIDATION_REQUIRED, "Accepted archive record is required")
            findings = self.session.scalars(
                select(Finding).where(
                    Finding.project_id == project_id,
                    Finding.change_id == request.change_id,
                    Finding.status == "open",
                )
            ).all()
            ensure_no_open_critical_findings(
                [
                    FindingRef(
                        finding_id=item.finding_id,
                        project_id=item.project_id,
                        change_id=item.change_id,
                        task_id=item.task_id,
                        severity=item.severity,
                        status=item.status,
                    )
                    for item in findings
                ],
                project_id=project_id,
                change_id=request.change_id,
            )
        output_artifacts = (
            None
            if request.output_artifacts is None
            else [
                {
                    "artifact_id": str(artifact.artifact_id),
                    "artifact_type": artifact.artifact_type,
                    "current_version": artifact.current_version,
                }
                for artifact in request.output_artifacts
            ]
        )
        try:
            apply_change_phase(
                phase,
                status=request.status,
                output_artifacts=output_artifacts,
                blocking_reason=request.blocking_reason,
                expected_version=request.expected_version,
            )
        except DomainError:
            raise
        self.session.flush()
        self._audit(
            "update_change_phase",
            project_id=project_id,
            change_id=request.change_id,
            phase=request.phase,
        )
        return ChangePhaseSummary(
            project_id=phase.project_id,
            change_id=phase.change_id,
            phase=phase.phase,
            status=phase.status,
            output_artifacts=tuple(
                ArtifactReference(
                    artifact_id=UUID(str(item["artifact_id"])),
                    artifact_type=str(item["artifact_type"]),
                    current_version=item.get("current_version"),
                )
                for item in phase.output_artifacts
            ),
            blocking_reason=phase.blocking_reason,
            current_version=phase.current_version,
        )

    def list_change_phases(self, project_id: UUID, change_id: UUID) -> Sequence[ChangePhaseRef]:
        change = self.session.scalar(
            select(Change).where(Change.project_id == project_id, Change.change_id == change_id)
        )
        if change is None:
            raise DomainError(CHANGE_NOT_FOUND, "Change does not exist in the project")
        phases = self.session.scalars(
            select(ChangePhase)
            .where(
                ChangePhase.project_id == project_id,
                ChangePhase.change_id == change_id,
            )
            .order_by(ChangePhase.change_phase_id)
        ).all()
        by_name = {phase.phase: phase for phase in phases}
        return [
            ChangePhaseRef(
                phase=phase_name,
                status=by_name[phase_name].status,
                output_artifacts=by_name[phase_name].output_artifacts,
                blocking_reason=by_name[phase_name].blocking_reason,
                current_version=by_name[phase_name].current_version,
            )
            for phase_name in SDD_PHASE_SEQUENCE
            if phase_name in by_name
        ]

    def has_approved_specification(self, project_id: UUID, change_id: UUID) -> bool:
        return (
            self.session.scalar(
                select(Specification.specification_id).where(
                    Specification.project_id == project_id,
                    Specification.change_id == change_id,
                    Specification.status == "approved",
                )
            )
            is not None
        )

    def find_idempotency_record(
        self,
        project_id: UUID,
        tool_name: str,
        idempotency_key: str,
    ) -> StoredIdempotencyRecord | None:
        record = self.session.scalar(
            select(IdempotencyRecord).where(
                IdempotencyRecord.project_id == project_id,
                IdempotencyRecord.tool_name == tool_name,
                IdempotencyRecord.idempotency_key == idempotency_key.strip(),
            )
        )
        if record is None:
            return None
        return StoredIdempotencyRecord(
            payload_hash=record.payload_hash,
            payload=record.payload_json,
            response_envelope=record.response_envelope,
        )

    def save_idempotency_record(
        self,
        *,
        project_id: UUID,
        tool_name: str,
        idempotency_key: str,
        payload_hash: str,
        payload: Mapping[str, object],
        response_envelope: Mapping[str, object],
        artifact_id: UUID | None = None,
        current_version: int | None = None,
    ) -> None:
        self.session.flush()
        if artifact_id is not None:
            artifact_id = self.session.scalar(
                select(Artifact.artifact_id).where(Artifact.artifact_id == artifact_id)
            )
        existing = self.session.scalar(
            select(IdempotencyRecord).where(
                IdempotencyRecord.project_id == project_id,
                IdempotencyRecord.tool_name == tool_name,
                IdempotencyRecord.idempotency_key == idempotency_key.strip(),
            )
        )
        if existing is None:
            self.session.add(
                IdempotencyRecord(
                    project_id=project_id,
                    tool_name=tool_name,
                    idempotency_key=idempotency_key.strip(),
                    payload_hash=payload_hash,
                    payload_json=dict(payload),
                    response_envelope=dict(canonical_payload(response_envelope)),
                    artifact_id=artifact_id,
                    current_version=current_version,
                )
            )
            self.session.flush()
        elif existing.payload_hash != payload_hash:
            raise DomainError(
                IDEMPOTENCY_CONFLICT,
                "The same idempotency key was used with a different payload",
            )

    def _save_project_idempotency(
        self,
        *,
        project: Project,
        key: str,
        payload: Mapping[str, object],
        result: RegisteredProject,
    ) -> None:
        envelope = ResponseEnvelope.success(
            project_id=project.project_id,
            current_version=result.current_version,
            message="Project registered",
            metadata={
                "project_name": result.project_name,
                "local_path": result.local_path,
                "gitlab_repository_url": result.gitlab_repository_url,
                "status": result.status,
            },
        )
        self.save_idempotency_record(
            project_id=project.project_id,
            tool_name="register_project",
            idempotency_key=key,
            payload_hash=canonical_payload_hash(payload),
            payload=payload,
            response_envelope=envelope.to_mapping(),
            current_version=result.current_version,
        )

    @staticmethod
    def _registered_project_from_envelope(
        envelope: Mapping[str, object],
    ) -> RegisteredProject:
        response = ResponseEnvelope.from_mapping(envelope)
        metadata = response.metadata
        return RegisteredProject(
            project_id=response.project_id,
            project_name=str(metadata["project_name"]),
            local_path=str(metadata["local_path"]),
            gitlab_repository_url=metadata.get("gitlab_repository_url"),
            status=metadata.get("status", "active"),
            current_version=response.current_version or 1,
        )

    @staticmethod
    def _project_result(project: Project) -> RegisteredProject:
        return RegisteredProject(
            project_id=project.project_id,
            project_name=project.name,
            local_path=project.local_path,
            gitlab_repository_url=project.gitlab_repository_url,
            status=project.status,
            current_version=1,
        )

    def _audit(
        self,
        tool: str,
        *,
        project_id: UUID | None = None,
        change_id: UUID | None = None,
        phase: str | None = None,
    ) -> None:
        self.session.add(
            AuditLog(
                tool=tool,
                project_id=project_id,
                change_id=change_id,
                phase=phase,
                result="success",
                payload_json={},
            )
        )
        self.session.flush()
