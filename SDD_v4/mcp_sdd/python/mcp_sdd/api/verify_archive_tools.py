"""Domain-facing verify/archive and traceability API tool contracts and callables."""

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from typing import Protocol
from uuid import UUID

from mcp_sdd.api.contracts import (
    ArtifactReference,
    ContractError,
    ProjectLocator,
    ProjectResolutionCandidate,
    ResponseEnvelope,
    StoredIdempotencyRecord,
    canonical_payload_hash,
    idempotency_payload,
    reject_arbitrary_sql_fields,
    replay_or_conflict,
    require_idempotency_key,
    resolve_project_contract,
    resolve_write_project_contract,
)
from mcp_sdd.api.project_tools import ToolDescriptor
from mcp_sdd.db.session import run_repository_atomically
from mcp_sdd.domain.core import DomainError, FindingRef, ensure_no_open_critical_findings

VERIFY_ARCHIVE_TOOLS: tuple[ToolDescriptor, ...] = (
    ToolDescriptor(
        name="create_verification_report",
        description="Create a verify-phase report for one project/change.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "task_plan_id",
            "report_key",
            "title",
            "summary",
            "status",
            "verified_by",
            "metadata",
            "idempotency_key",
            "expected_version",
        ),
    ),
    ToolDescriptor(
        name="record_finding",
        description="Record a verification finding linked to report, task, or step.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "verification_report_id",
            "task_id",
            "verification_step_id",
            "finding_key",
            "title",
            "description",
            "severity",
            "status",
            "remediation",
            "idempotency_key",
        ),
    ),
    ToolDescriptor(
        name="record_evidence",
        description="Record verification evidence linked to report, finding, task, or step.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "verification_report_id",
            "finding_id",
            "finding_key",
            "finding_title",
            "finding_description",
            "finding_severity",
            "task_id",
            "verification_step_id",
            "evidence_key",
            "evidence_type",
            "status",
            "content",
            "recorded_by",
            "idempotency_key",
        ),
    ),
    ToolDescriptor(
        name="get_verification_context",
        description="Return the minimal verify-phase context package for one change.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
        ),
    ),
    ToolDescriptor(
        name="create_archive_record",
        description="Create an archive record and traceability snapshot for a change.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "verification_report_id",
            "status",
            "summary",
            "archived_by",
            "traceability_snapshot",
            "idempotency_key",
            "expected_version",
        ),
    ),
    ToolDescriptor(
        name="get_archive_record",
        description="Return the archive record for one change.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
        ),
    ),
    ToolDescriptor(
        name="create_relation",
        description="Create a typed traceability relation between project artifacts.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "source_artifact_id",
            "target_artifact_id",
            "relation_type",
            "justification",
            "idempotency_key",
        ),
    ),
    ToolDescriptor(
        name="get_traceability",
        description="Return typed traceability edges for an artifact or change.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "artifact_id",
            "direction",
            "depth",
        ),
    ),
    ToolDescriptor(
        name="get_artifact_history",
        description="Return version and audit history for one artifact.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "artifact_id",
        ),
    ),
    ToolDescriptor(
        name="get_change_context",
        description="Return a compact change context with phases and traceability.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
        ),
    ),
)


@dataclass(frozen=True)
class ChangeScopedInput:
    """Base input for verify/archive tools scoped to one change."""

    project_locator: ProjectLocator
    change_id: UUID

    @classmethod
    def from_mapping(cls, payload: Mapping[str, object]) -> "ChangeScopedInput":
        reject_arbitrary_sql_fields(payload)
        return cls(
            project_locator=ProjectLocator.from_mapping(payload),
            change_id=_required_uuid(payload, "change_id"),
        )


@dataclass(frozen=True)
class ArtifactLookupInput(ChangeScopedInput):
    """Lookup input for one artifact inside a change context."""

    artifact_id: UUID

    @classmethod
    def from_mapping(cls, payload: Mapping[str, object]) -> "ArtifactLookupInput":
        base = ChangeScopedInput.from_mapping(payload)
        return cls(
            project_locator=base.project_locator,
            change_id=base.change_id,
            artifact_id=_required_uuid(payload, "artifact_id"),
        )


@dataclass(frozen=True)
class TraceabilityLookupInput(ChangeScopedInput):
    """Traceability lookup input with bounded traversal options."""

    artifact_id: UUID | None = None
    direction: str = "both"
    depth: int = 1

    @classmethod
    def from_mapping(cls, payload: Mapping[str, object]) -> "TraceabilityLookupInput":
        base = ChangeScopedInput.from_mapping(payload)
        return cls(
            project_locator=base.project_locator,
            change_id=base.change_id,
            artifact_id=_optional_uuid(payload.get("artifact_id"), "artifact_id"),
            direction=_optional_direction(payload.get("direction")),
            depth=_optional_positive_int(payload.get("depth"), "depth", default=1),
        )


@dataclass(frozen=True)
class DomainArtifactInput(ChangeScopedInput):
    """Generic domain artifact write contract with validated named fields."""

    values: Mapping[str, object]

    @classmethod
    def from_mapping(
        cls,
        payload: Mapping[str, object],
        *,
        required_fields: Sequence[str],
        optional_fields: Sequence[str] = (),
    ) -> "DomainArtifactInput":
        base = ChangeScopedInput.from_mapping(payload)
        values: dict[str, object] = {}
        for field_name in required_fields:
            values[field_name] = _coerce_domain_value(
                _required_value(payload, field_name),
                field_name,
            )
        for field_name in optional_fields:
            if field_name in payload:
                values[field_name] = _coerce_domain_value(payload[field_name], field_name)
        return cls(
            project_locator=base.project_locator,
            change_id=base.change_id,
            values=values,
        )


@dataclass(frozen=True)
class ArtifactSummary:
    """Canonical artifact summary returned by repositories."""

    artifact_id: UUID
    artifact_type: str
    current_version: int
    summary: Mapping[str, object]


@dataclass(frozen=True)
class TraceabilityEdge:
    """Typed traceability edge returned by repositories."""

    source_artifact_id: UUID
    target_artifact_id: UUID
    relation_type: str
    status: str = "active"
    justification: str | None = None


@dataclass(frozen=True)
class VerificationContextPackage:
    """Minimal verification context for a change."""

    reports: tuple[Mapping[str, object], ...]
    findings: tuple[Mapping[str, object], ...]
    evidence: tuple[Mapping[str, object], ...]
    open_critical_findings: tuple[Mapping[str, object], ...] = ()
    verification_steps: tuple[Mapping[str, object], ...] = ()


@dataclass(frozen=True)
class TraceabilityPackage:
    """Traceability context package for one artifact or change."""

    artifact_id: UUID | None
    edges: tuple[TraceabilityEdge, ...]
    requirements: tuple[Mapping[str, object], ...] = ()
    specifications: tuple[Mapping[str, object], ...] = ()
    task_plans: tuple[Mapping[str, object], ...] = ()
    tasks: tuple[Mapping[str, object], ...] = ()


@dataclass(frozen=True)
class ArtifactHistoryPackage:
    """Version and audit history for one artifact."""

    artifact_id: UUID
    versions: tuple[Mapping[str, object], ...]
    audit_events: tuple[Mapping[str, object], ...] = ()


@dataclass(frozen=True)
class ChangeContextPackage:
    """Compact change context used as a safe next tool for broad recovery."""

    change: Mapping[str, object]
    phases: tuple[Mapping[str, object], ...]
    artifacts: tuple[Mapping[str, object], ...]
    traceability: tuple[TraceabilityEdge, ...] = ()


class VerifyArchiveToolRepository(Protocol):
    """Persistence boundary required by verify/archive and traceability callables."""

    def find_projects(
        self,
        *,
        project_id: UUID | None = None,
        project_name: str | None = None,
        local_path: str | None = None,
        gitlab_repository_url: str | None = None,
    ) -> Sequence[ProjectResolutionCandidate]: ...

    def create_verification_report(
        self,
        project_id: UUID,
        request: DomainArtifactInput,
    ) -> ArtifactSummary: ...

    def record_finding(
        self,
        project_id: UUID,
        request: DomainArtifactInput,
    ) -> ArtifactSummary: ...

    def record_evidence(
        self,
        project_id: UUID,
        request: DomainArtifactInput,
    ) -> ArtifactSummary: ...

    def get_verification_context(
        self,
        project_id: UUID,
        change_id: UUID,
    ) -> VerificationContextPackage: ...

    def list_open_findings(
        self,
        project_id: UUID,
        change_id: UUID,
        task_id: UUID | None = None,
    ) -> Sequence[FindingRef]: ...

    def create_archive_record(
        self,
        project_id: UUID,
        request: DomainArtifactInput,
    ) -> ArtifactSummary: ...

    def get_archive_record(self, project_id: UUID, change_id: UUID) -> ArtifactSummary: ...

    def create_relation(
        self,
        project_id: UUID,
        request: DomainArtifactInput,
    ) -> ArtifactSummary: ...

    def get_traceability(
        self,
        project_id: UUID,
        request: TraceabilityLookupInput,
    ) -> TraceabilityPackage: ...

    def get_artifact_history(
        self,
        project_id: UUID,
        change_id: UUID,
        artifact_id: UUID,
    ) -> ArtifactHistoryPackage: ...

    def get_change_context(self, project_id: UUID, change_id: UUID) -> ChangeContextPackage: ...

    def find_idempotency_record(
        self,
        project_id: UUID,
        tool_name: str,
        idempotency_key: str,
    ) -> StoredIdempotencyRecord | None: ...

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
    ) -> None: ...


def create_verification_report(
    payload: Mapping[str, object],
    *,
    repository: VerifyArchiveToolRepository,
) -> ResponseEnvelope:
    return _write_tool(
        payload,
        repository=repository,
        tool_name="create_verification_report",
        required_fields=("report_key", "title", "summary"),
        optional_fields=(
            "task_plan_id",
            "status",
            "verified_by",
            "metadata",
            "idempotency_key",
            "expected_version",
        ),
        operation=lambda project_id, request: repository.create_verification_report(
            project_id,
            request,
        ),
        message="Verification report created",
    )


def record_finding(
    payload: Mapping[str, object],
    *,
    repository: VerifyArchiveToolRepository,
) -> ResponseEnvelope:
    return _write_tool(
        payload,
        repository=repository,
        tool_name="record_finding",
        required_fields=(
            "verification_report_id",
            "finding_key",
            "title",
            "description",
            "severity",
        ),
        optional_fields=(
            "task_id",
            "verification_step_id",
            "finding_type",
            "rule_key",
            "check_key",
            "linked_artifact_ids",
            "status",
            "remediation",
            "idempotency_key",
        ),
        operation=lambda project_id, request: _record_finding_with_contract(
            repository, project_id, request
        ),
        message="Finding recorded",
        relations=("verification_report->finding",),
    )


def record_evidence(
    payload: Mapping[str, object],
    *,
    repository: VerifyArchiveToolRepository,
) -> ResponseEnvelope:
    return _write_tool(
        payload,
        repository=repository,
        tool_name="record_evidence",
        required_fields=("verification_report_id", "evidence_key", "evidence_type", "status"),
        optional_fields=(
            "finding_id",
            "finding_key",
            "finding_title",
            "finding_description",
            "finding_severity",
            "task_id",
            "verification_step_id",
            "content",
            "recorded_by",
            "idempotency_key",
        ),
        operation=lambda project_id, request: _record_evidence_with_failure_contract(
            repository, project_id, request
        ),
        message="Evidence recorded",
        relations=("verification_report->evidence",),
    )


def _record_evidence_with_failure_contract(
    repository: VerifyArchiveToolRepository,
    project_id: UUID,
    request: DomainArtifactInput,
) -> ArtifactSummary:
    if request.values.get("status") == "failed" and not (
        request.values.get("finding_id")
        or (
            request.values.get("finding_key")
            and request.values.get("finding_title")
            and request.values.get("finding_description")
            and request.values.get("finding_severity")
        )
    ):
        raise DomainError(
            "INVALID_TOOL_INPUT",
            "Failed evidence must link to or define a finding",
        )
    return repository.record_evidence(project_id, request)


def _record_finding_with_contract(
    repository: VerifyArchiveToolRepository,
    project_id: UUID,
    request: DomainArtifactInput,
) -> ArtifactSummary:
    finding_type = request.values.get("finding_type", "non_conformity")
    if (
        "finding_type" in request.values
        and finding_type == "non_conformity"
        and not (
        request.values.get("rule_key")
        or request.values.get("check_key")
        or request.values.get("linked_artifact_ids")
        )
    ):
        raise DomainError(
            "INVALID_TOOL_INPUT",
            "Non-conformity findings must link to a rule, check, or artifact",
        )
    return repository.record_finding(project_id, request)


def get_verification_context(
    payload: Mapping[str, object],
    *,
    repository: VerifyArchiveToolRepository,
) -> ResponseEnvelope:
    project_id: UUID | None = None
    change_id: UUID | None = None
    try:
        request = ChangeScopedInput.from_mapping(payload)
        change_id = request.change_id
        project_id = _resolve_project(request.project_locator, repository).project_id
        context = repository.get_verification_context(project_id, request.change_id)
    except DomainError as error:
        return ResponseEnvelope.from_error(error, project_id=project_id, change_id=change_id)

    return ResponseEnvelope.success(
        project_id=project_id,
        change_id=change_id,
        message="Verification context resolved",
        metadata={
            "reports": context.reports,
            "findings": context.findings,
            "evidence": context.evidence,
            "open_critical_findings": context.open_critical_findings,
            "verification_steps": context.verification_steps,
        },
    )


def create_archive_record(
    payload: Mapping[str, object],
    *,
    repository: VerifyArchiveToolRepository,
) -> ResponseEnvelope:
    return _write_tool(
        payload,
        repository=repository,
        tool_name="create_archive_record",
        required_fields=("status", "summary", "traceability_snapshot"),
        optional_fields=(
            "verification_report_id",
            "archived_by",
            "idempotency_key",
            "expected_version",
        ),
        operation=lambda project_id, request: _create_archive_record_with_invariants(
            project_id,
            request,
            repository,
        ),
        message="Archive record created",
        relations=("archive_record->traceability_snapshot",),
    )


def get_archive_record(
    payload: Mapping[str, object],
    *,
    repository: VerifyArchiveToolRepository,
) -> ResponseEnvelope:
    project_id: UUID | None = None
    change_id: UUID | None = None
    try:
        request = ChangeScopedInput.from_mapping(payload)
        change_id = request.change_id
        project_id = _resolve_project(request.project_locator, repository).project_id
        artifact = repository.get_archive_record(project_id, request.change_id)
    except DomainError as error:
        return ResponseEnvelope.from_error(error, project_id=project_id, change_id=change_id)

    return _artifact_success(
        project_id=project_id,
        change_id=change_id,
        artifact=artifact,
        message="Archive record resolved",
    )


def create_relation(
    payload: Mapping[str, object],
    *,
    repository: VerifyArchiveToolRepository,
) -> ResponseEnvelope:
    return _write_tool(
        payload,
        repository=repository,
        tool_name="create_relation",
        required_fields=("source_artifact_id", "target_artifact_id", "relation_type"),
        optional_fields=("justification", "idempotency_key"),
        operation=lambda project_id, request: repository.create_relation(project_id, request),
        message="Traceability relation created",
        relations=("artifact->artifact",),
    )


def get_traceability(
    payload: Mapping[str, object],
    *,
    repository: VerifyArchiveToolRepository,
) -> ResponseEnvelope:
    project_id: UUID | None = None
    change_id: UUID | None = None
    try:
        request = TraceabilityLookupInput.from_mapping(payload)
        change_id = request.change_id
        project_id = _resolve_project(request.project_locator, repository).project_id
        package = repository.get_traceability(project_id, request)
    except DomainError as error:
        return ResponseEnvelope.from_error(error, project_id=project_id, change_id=change_id)

    return ResponseEnvelope.success(
        project_id=project_id,
        change_id=change_id,
        message="Traceability resolved",
        metadata={
            "artifact_id": None if package.artifact_id is None else str(package.artifact_id),
            "edges": tuple(_traceability_edge(edge) for edge in package.edges),
            "requirements": package.requirements,
            "specifications": package.specifications,
            "task_plans": package.task_plans,
            "tasks": package.tasks,
        },
    )


def get_artifact_history(
    payload: Mapping[str, object],
    *,
    repository: VerifyArchiveToolRepository,
) -> ResponseEnvelope:
    project_id: UUID | None = None
    change_id: UUID | None = None
    try:
        request = ArtifactLookupInput.from_mapping(payload)
        change_id = request.change_id
        project_id = _resolve_project(request.project_locator, repository).project_id
        package = repository.get_artifact_history(
            project_id,
            request.change_id,
            request.artifact_id,
        )
    except DomainError as error:
        return ResponseEnvelope.from_error(error, project_id=project_id, change_id=change_id)

    return ResponseEnvelope.success(
        project_id=project_id,
        change_id=change_id,
        message="Artifact history resolved",
        metadata={
            "artifact_id": str(package.artifact_id),
            "versions": package.versions,
            "audit_events": package.audit_events,
        },
    )


def get_change_context(
    payload: Mapping[str, object],
    *,
    repository: VerifyArchiveToolRepository,
) -> ResponseEnvelope:
    project_id: UUID | None = None
    change_id: UUID | None = None
    try:
        request = ChangeScopedInput.from_mapping(payload)
        change_id = request.change_id
        project_id = _resolve_project(request.project_locator, repository).project_id
        context = repository.get_change_context(project_id, request.change_id)
    except DomainError as error:
        return ResponseEnvelope.from_error(error, project_id=project_id, change_id=change_id)

    return ResponseEnvelope.success(
        project_id=project_id,
        change_id=change_id,
        message="Change context resolved",
        metadata={
            "change": context.change,
            "phases": context.phases,
            "artifacts": context.artifacts,
            "traceability": tuple(_traceability_edge(edge) for edge in context.traceability),
        },
    )


def _write_tool(
    payload: Mapping[str, object],
    *,
    repository: VerifyArchiveToolRepository,
    tool_name: str,
    required_fields: Sequence[str],
    optional_fields: Sequence[str],
    operation: Callable[[UUID, DomainArtifactInput], ArtifactSummary],
    message: str,
    relations: Sequence[str] = (),
) -> ResponseEnvelope:
    project_id: UUID | None = None
    change_id: UUID | None = None
    try:
        request = DomainArtifactInput.from_mapping(
            payload,
            required_fields=required_fields,
            optional_fields=optional_fields,
        )
        change_id = request.change_id
        project_id = _resolve_write_project(request.project_locator, repository).project_id
        idempotency_key = require_idempotency_key(request.values.get("idempotency_key"))

        def execute() -> ResponseEnvelope:
            artifact = operation(project_id, request)
            return _artifact_success(
                project_id=project_id,
                change_id=change_id,
                artifact=artifact,
                message=message,
                relations=relations,
            )

        return _idempotent_response(
            repository=repository,
            project_id=project_id,
            tool_name=tool_name,
            idempotency_key=idempotency_key,
            payload=payload,
            execute=execute,
        )
    except DomainError as error:
        return ResponseEnvelope.from_error(error, project_id=project_id, change_id=change_id)


def _create_archive_record_with_invariants(
    project_id: UUID,
    request: DomainArtifactInput,
    repository: VerifyArchiveToolRepository,
) -> ArtifactSummary:
    if request.values["status"] == "archived":
        ensure_no_open_critical_findings(
            list(repository.list_open_findings(project_id, request.change_id)),
            project_id=project_id,
            change_id=request.change_id,
        )
    return repository.create_archive_record(project_id, request)


def _idempotent_response(
    *,
    repository: VerifyArchiveToolRepository,
    project_id: UUID,
    tool_name: str,
    idempotency_key: str,
    payload: Mapping[str, object],
    execute: Callable[[], ResponseEnvelope],
) -> ResponseEnvelope:
    payload_json = idempotency_payload(payload, idempotency_key=idempotency_key)
    payload_hash = canonical_payload_hash(payload_json)
    def persist() -> ResponseEnvelope:
        replay = replay_or_conflict(
            record=repository.find_idempotency_record(project_id, tool_name, idempotency_key),
            payload_hash=payload_hash,
            project_id=project_id,
            tool_name=tool_name,
            idempotency_key=idempotency_key,
        )
        if replay is not None:
            return replay
        response = execute()
        persisted_response = response.to_mapping()
        first_artifact = response.artifacts[0] if response.artifacts else None
        repository.save_idempotency_record(
            project_id=project_id,
            tool_name=tool_name,
            idempotency_key=idempotency_key,
            payload_hash=payload_hash,
            payload=payload_json,
            response_envelope=persisted_response,
            artifact_id=None if first_artifact is None else first_artifact.artifact_id,
            current_version=response.current_version,
        )
        return ResponseEnvelope.from_mapping(persisted_response)

    return run_repository_atomically(repository, persist)


def _artifact_success(
    *,
    project_id: UUID,
    change_id: UUID,
    artifact: ArtifactSummary,
    message: str,
    relations: Sequence[str] = (),
) -> ResponseEnvelope:
    return ResponseEnvelope.success(
        project_id=project_id,
        change_id=change_id,
        artifacts=(_artifact_reference(artifact),),
        current_version=artifact.current_version,
        relations=relations,
        message=message,
        metadata=artifact.summary,
    )


def _artifact_reference(artifact: ArtifactSummary) -> ArtifactReference:
    return ArtifactReference(
        artifact_id=artifact.artifact_id,
        artifact_type=artifact.artifact_type,
        current_version=artifact.current_version,
    )


def _traceability_edge(edge: TraceabilityEdge) -> Mapping[str, object]:
    payload: dict[str, object] = {
        "source_artifact_id": str(edge.source_artifact_id),
        "target_artifact_id": str(edge.target_artifact_id),
        "relation_type": edge.relation_type,
        "status": edge.status,
    }
    if edge.justification is not None:
        payload["justification"] = edge.justification
    return payload


def _resolve_project(
    locator: ProjectLocator,
    repository: VerifyArchiveToolRepository,
) -> ProjectResolutionCandidate:
    return resolve_project_contract(
        locator,
        repository.find_projects(**locator.locator_values),
    )


def _resolve_write_project(
    locator: ProjectLocator,
    repository: VerifyArchiveToolRepository,
) -> ProjectResolutionCandidate:
    return resolve_write_project_contract(
        locator,
        repository.find_projects(**locator.locator_values),
    )


def _required_value(payload: Mapping[str, object], field_name: str) -> object:
    value = payload.get(field_name)
    if value is None or value == "":
        raise ContractError(
            "INVALID_TOOL_INPUT",
            f"{field_name} is required",
            blockers=(field_name,),
            recommended_next_tool="get_change_context",
        )
    return value


def _coerce_domain_value(value: object, field_name: str) -> object:
    if field_name.endswith("_id"):
        return _coerce_uuid_value(value, field_name)
    if field_name in {"expected_version", "depth"}:
        return _coerce_int_value(value, field_name)
    if field_name in {"metadata", "content", "traceability_snapshot"}:
        return _coerce_mapping(value, field_name)
    if field_name in {"severity", "status", "relation_type"}:
        return _required_str_value(value, field_name)
    return value


def _coerce_mapping(value: object, field_name: str) -> Mapping[str, object]:
    if not isinstance(value, Mapping):
        raise ContractError(
            "INVALID_TOOL_INPUT",
            f"{field_name} must be an object",
            blockers=(field_name,),
            recommended_next_tool="get_change_context",
        )
    return dict(value)


def _coerce_uuid_value(value: object, field_name: str) -> UUID:
    uuid_value = _optional_uuid(value, field_name)
    if uuid_value is None:
        raise ContractError(
            "INVALID_TOOL_INPUT",
            f"{field_name} is required",
            blockers=(field_name,),
            recommended_next_tool="get_change_context",
        )
    return uuid_value


def _optional_uuid(value: object, field_name: str) -> UUID | None:
    if value is None or value == "":
        return None
    if isinstance(value, UUID):
        return value
    if isinstance(value, str):
        try:
            return UUID(value)
        except ValueError as exc:
            raise ContractError(
                "INVALID_TOOL_INPUT",
                f"{field_name} must be a valid UUID string",
                blockers=(field_name,),
                recommended_next_tool="get_change_context",
            ) from exc
    raise ContractError(
        "INVALID_TOOL_INPUT",
        f"{field_name} must be a valid UUID string",
        blockers=(field_name,),
        recommended_next_tool="get_change_context",
    )


def _optional_direction(value: object) -> str:
    if value is None:
        return "both"
    direction = _required_str_value(value, "direction")
    if direction not in {"inbound", "outbound", "both"}:
        raise ContractError(
            "INVALID_TOOL_INPUT",
            "direction must be inbound, outbound, or both",
            blockers=("direction",),
            recommended_next_tool="get_change_context",
        )
    return direction


def _optional_positive_int(value: object, field_name: str, *, default: int) -> int:
    if value is None:
        return default
    coerced = _coerce_int_value(value, field_name)
    if coerced < 1:
        raise ContractError(
            "INVALID_TOOL_INPUT",
            f"{field_name} must be greater than zero",
            blockers=(field_name,),
            recommended_next_tool="get_change_context",
        )
    return coerced


def _coerce_int_value(value: object, field_name: str) -> int:
    if isinstance(value, int):
        return value
    raise ContractError(
        "INVALID_TOOL_INPUT",
        f"{field_name} must be an integer",
        blockers=(field_name,),
        recommended_next_tool="get_change_context",
    )


def _required_str_value(value: object, field_name: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ContractError(
            "INVALID_TOOL_INPUT",
            f"{field_name} must be a non-empty string",
            blockers=(field_name,),
            recommended_next_tool="get_change_context",
        )
    return value.strip()


def _required_uuid(payload: Mapping[str, object], field_name: str) -> UUID:
    return _coerce_uuid_value(payload.get(field_name), field_name)
