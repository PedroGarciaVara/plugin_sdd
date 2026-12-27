"""Domain-facing change and SDD phase API tool contracts and callables."""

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
from mcp_sdd.domain.core import (
    SDD_PHASE_SEQUENCE,
    ChangePhaseRef,
    ChangePhaseStatus,
    DomainError,
    SddPhase,
)
from mcp_sdd.domain.core import (
    get_next_sdd_phase as resolve_next_sdd_phase,
)

CHANGE_PHASE_TOOLS: tuple[ToolDescriptor, ...] = (
    ToolDescriptor(
        name="create_change",
        description="Create an SDD change for a resolved project.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_key",
            "title",
            "objective",
            "idempotency_key",
            "expected_version",
        ),
    ),
    ToolDescriptor(
        name="update_change_phase",
        description="Update one SDD phase state using domain phase transition rules.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "phase",
            "status",
            "output_artifacts",
            "blocking_reason",
            "idempotency_key",
            "expected_version",
        ),
    ),
    ToolDescriptor(
        name="get_next_sdd_phase",
        description="Return the next executable SDD phase or actionable blockers.",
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
class CreateChangeInput:
    """Input contract for creating an SDD change."""

    project_locator: ProjectLocator
    change_key: str
    title: str
    objective: str | None = None
    idempotency_key: str | None = None
    expected_version: int | None = None

    @classmethod
    def from_mapping(cls, payload: Mapping[str, object]) -> "CreateChangeInput":
        reject_arbitrary_sql_fields(payload)
        return cls(
            project_locator=ProjectLocator.from_mapping(payload),
            change_key=_required_text(payload, "change_key"),
            title=_required_text(payload, "title"),
            objective=_optional_text(payload.get("objective")),
            idempotency_key=_optional_text(payload.get("idempotency_key")),
            expected_version=_optional_int(payload.get("expected_version"), "expected_version"),
        )


@dataclass(frozen=True)
class UpdateChangePhaseInput:
    """Input contract for updating one SDD change phase."""

    project_locator: ProjectLocator
    change_id: UUID
    phase: SddPhase
    status: ChangePhaseStatus
    output_artifacts: tuple[ArtifactReference, ...] | None = None
    blocking_reason: str | None = None
    idempotency_key: str | None = None
    expected_version: int | None = None

    @classmethod
    def from_mapping(cls, payload: Mapping[str, object]) -> "UpdateChangePhaseInput":
        reject_arbitrary_sql_fields(payload)
        return cls(
            project_locator=ProjectLocator.from_mapping(payload),
            change_id=_required_uuid(payload, "change_id"),
            phase=_required_phase(payload, "phase"),
            status=_required_phase_status(payload, "status"),
            output_artifacts=_optional_artifact_references(payload.get("output_artifacts")),
            blocking_reason=_optional_text(payload.get("blocking_reason")),
            idempotency_key=_optional_text(payload.get("idempotency_key")),
            expected_version=_optional_int(payload.get("expected_version"), "expected_version"),
        )


@dataclass(frozen=True)
class GetNextSddPhaseInput:
    """Input contract for computing the next SDD phase."""

    project_locator: ProjectLocator
    change_id: UUID

    @classmethod
    def from_mapping(cls, payload: Mapping[str, object]) -> "GetNextSddPhaseInput":
        reject_arbitrary_sql_fields(payload)
        return cls(
            project_locator=ProjectLocator.from_mapping(payload),
            change_id=_required_uuid(payload, "change_id"),
        )


@dataclass(frozen=True)
class CreatedChange:
    """Canonical change identity returned by the repository."""

    project_id: UUID
    change_id: UUID
    change_key: str
    title: str
    current_version: int


@dataclass(frozen=True)
class ChangePhaseSummary:
    """Canonical phase state returned by the repository."""

    project_id: UUID
    change_id: UUID
    phase: SddPhase
    status: ChangePhaseStatus
    output_artifacts: tuple[ArtifactReference, ...]
    blocking_reason: str | None = None
    current_version: int | None = None


class ChangeToolRepository(Protocol):
    """Persistence boundary required by change/fase callables."""

    def find_projects(
        self,
        *,
        project_id: UUID | None = None,
        project_name: str | None = None,
        local_path: str | None = None,
        gitlab_repository_url: str | None = None,
    ) -> Sequence[ProjectResolutionCandidate]: ...

    def create_change(
        self,
        project_id: UUID,
        request: CreateChangeInput,
    ) -> CreatedChange: ...

    def update_change_phase(
        self,
        project_id: UUID,
        request: UpdateChangePhaseInput,
    ) -> ChangePhaseSummary: ...

    def list_change_phases(
        self,
        project_id: UUID,
        change_id: UUID,
    ) -> Sequence[ChangePhaseRef]: ...

    def has_approved_specification(
        self,
        project_id: UUID,
        change_id: UUID,
    ) -> bool: ...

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


def create_change(
    payload: Mapping[str, object],
    *,
    repository: ChangeToolRepository,
) -> ResponseEnvelope:
    """Create an SDD change and return canonical project/change identity."""

    project_id: UUID | None = None
    try:
        request = CreateChangeInput.from_mapping(payload)
        candidate = _resolve_write_project(request.project_locator, repository)
        project_id = candidate.project_id
        idempotency_key = require_idempotency_key(request.idempotency_key)

        def execute() -> ResponseEnvelope:
            change = repository.create_change(candidate.project_id, request)
            return ResponseEnvelope.success(
                project_id=change.project_id,
                change_id=change.change_id,
                current_version=change.current_version,
                message="Change created",
                metadata={
                    "change_key": change.change_key,
                    "title": change.title,
                },
            )

        return _idempotent_response(
            repository=repository,
            project_id=project_id,
            tool_name="create_change",
            idempotency_key=idempotency_key,
            payload=payload,
            execute=execute,
        )
    except DomainError as error:
        return ResponseEnvelope.from_error(error, project_id=project_id)


def update_change_phase(
    payload: Mapping[str, object],
    *,
    repository: ChangeToolRepository,
) -> ResponseEnvelope:
    """Update one SDD phase and return structured errors for domain rejections."""

    project_id: UUID | None = None
    change_id: UUID | None = None
    try:
        request = UpdateChangePhaseInput.from_mapping(payload)
        change_id = request.change_id
        candidate = _resolve_write_project(request.project_locator, repository)
        project_id = candidate.project_id
        idempotency_key = require_idempotency_key(request.idempotency_key)

        def execute() -> ResponseEnvelope:
            phase = repository.update_change_phase(candidate.project_id, request)
            return ResponseEnvelope.success(
                project_id=phase.project_id,
                change_id=phase.change_id,
                artifacts=phase.output_artifacts,
                current_version=phase.current_version,
                message="Change phase updated",
                metadata={
                    "phase": phase.phase,
                    "status": phase.status,
                    "blocking_reason": phase.blocking_reason,
                },
            )

        return _idempotent_response(
            repository=repository,
            project_id=project_id,
            tool_name="update_change_phase",
            idempotency_key=idempotency_key,
            payload=payload,
            execute=execute,
        )
    except DomainError as error:
        return ResponseEnvelope.from_error(error, project_id=project_id, change_id=change_id)


def get_next_sdd_phase(
    payload: Mapping[str, object],
    *,
    repository: ChangeToolRepository,
) -> ResponseEnvelope:
    """Return next executable SDD phase or blockers using domain flow rules."""

    project_id: UUID | None = None
    change_id: UUID | None = None
    try:
        request = GetNextSddPhaseInput.from_mapping(payload)
        change_id = request.change_id
        candidate = _resolve_project(request.project_locator, repository)
        project_id = candidate.project_id
        next_phase = resolve_next_sdd_phase(
            list(repository.list_change_phases(candidate.project_id, request.change_id)),
            has_approved_specification=repository.has_approved_specification(
                candidate.project_id,
                request.change_id,
            ),
        )
    except DomainError as error:
        return ResponseEnvelope.from_error(error, project_id=project_id, change_id=change_id)

    blockers = () if next_phase.blocking_code is None else (next_phase.blocking_code,)
    return ResponseEnvelope.success(
        project_id=project_id,
        change_id=change_id,
        message=next_phase.message or "Next SDD phase resolved",
        metadata={
            "phase": next_phase.phase,
            "executable": next_phase.executable,
            "blockers": blockers,
        },
    )


def _resolve_project(
    locator: ProjectLocator,
    repository: ChangeToolRepository,
) -> ProjectResolutionCandidate:
    return resolve_project_contract(
        locator,
        repository.find_projects(**locator.locator_values),
    )


def _resolve_write_project(
    locator: ProjectLocator,
    repository: ChangeToolRepository,
) -> ProjectResolutionCandidate:
    return resolve_write_project_contract(
        locator,
        repository.find_projects(**locator.locator_values),
    )


def _idempotent_response(
    *,
    repository: ChangeToolRepository,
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


def _required_text(payload: Mapping[str, object], field_name: str) -> str:
    value = _optional_text(payload.get(field_name))
    if value is None:
        raise ContractError(
            "INVALID_TOOL_INPUT",
            f"{field_name} is required",
            blockers=(field_name,),
            recommended_next_tool="create_change",
        )
    return value


def _optional_text(value: object) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        raise ContractError(
            "INVALID_TOOL_INPUT",
            "Text input fields must be strings when provided",
            recommended_next_tool="resolve_project",
        )
    stripped = value.strip()
    return stripped or None


def _required_uuid(payload: Mapping[str, object], field_name: str) -> UUID:
    value = payload.get(field_name)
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
                recommended_next_tool="resolve_project",
            ) from exc
    raise ContractError(
        "INVALID_TOOL_INPUT",
        f"{field_name} is required",
        blockers=(field_name,),
        recommended_next_tool="resolve_project",
    )


def _optional_int(value: object, field_name: str) -> int | None:
    if value is None:
        return None
    if not isinstance(value, int):
        raise ContractError(
            "INVALID_TOOL_INPUT",
            f"{field_name} must be an integer when provided",
            blockers=(field_name,),
            recommended_next_tool="resolve_project",
        )
    return value


def _required_phase(payload: Mapping[str, object], field_name: str) -> SddPhase:
    value = _optional_text(payload.get(field_name))
    if value in SDD_PHASE_SEQUENCE:
        return value
    raise ContractError(
        "INVALID_TOOL_INPUT",
        f"{field_name} must be a valid SDD phase",
        blockers=(field_name,),
        recommended_next_tool="get_next_sdd_phase",
    )


def _required_phase_status(
    payload: Mapping[str, object],
    field_name: str,
) -> ChangePhaseStatus:
    value = _optional_text(payload.get(field_name))
    if value in {"not_started", "in_progress", "blocked", "completed", "superseded"}:
        return value
    raise ContractError(
        "INVALID_TOOL_INPUT",
        f"{field_name} must be a valid change phase status",
        blockers=(field_name,),
        recommended_next_tool="get_next_sdd_phase",
    )


def _optional_artifact_references(value: object) -> tuple[ArtifactReference, ...] | None:
    if value is None:
        return None
    if not isinstance(value, Sequence) or isinstance(value, (str, bytes)):
        raise ContractError(
            "INVALID_TOOL_INPUT",
            "output_artifacts must be a list of artifact references",
            blockers=("output_artifacts",),
            recommended_next_tool="update_change_phase",
        )

    artifacts = []
    for item in value:
        if not isinstance(item, Mapping):
            raise ContractError(
                "INVALID_TOOL_INPUT",
                "Each output artifact must be an object",
                blockers=("output_artifacts",),
                recommended_next_tool="update_change_phase",
            )
        artifacts.append(
            ArtifactReference(
                artifact_id=_required_uuid(item, "artifact_id"),
                artifact_type=_required_text(item, "artifact_type"),
                current_version=_optional_int(item.get("current_version"), "current_version"),
            )
        )
    return tuple(artifacts)
