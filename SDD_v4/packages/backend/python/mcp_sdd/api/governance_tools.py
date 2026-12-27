"""Model-facing automatic approvals; human decisions use the private host service."""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Protocol
from uuid import UUID

from mcp_sdd.api.contracts import (
    ProjectLocator,
    ProjectResolutionCandidate,
    ResponseEnvelope,
    StoredIdempotencyRecord,
    reject_arbitrary_sql_fields,
)
from mcp_sdd.api.project_tools import ToolDescriptor
from mcp_sdd.api.spec_tools import SpecArtifactSummary, _write_response
from mcp_sdd.domain.core import DomainError

GOVERNANCE_TOOLS: tuple[ToolDescriptor, ...] = (
    ToolDescriptor(
        name="approve_specification",
        description="Approve a specification automatically after its invariants pass.",
        input_fields=(
            "project_id", "project_name", "local_path", "gitlab_repository_url",
            "change_id", "specification_id", "expected_version", "idempotency_key",
        ),
    ),
    ToolDescriptor(
        name="approve_task_plan",
        description="Approve a task plan automatically after its invariants pass.",
        input_fields=(
            "project_id", "project_name", "local_path", "gitlab_repository_url",
            "change_id", "task_plan_id", "expected_version", "idempotency_key",
        ),
    ),
)


@dataclass(frozen=True)
class GovernanceInput:
    project_locator: ProjectLocator
    change_id: UUID
    values: Mapping[str, object]
    idempotency_key: str | None = None

    @classmethod
    def from_mapping(
        cls,
        payload: Mapping[str, object],
        *,
        required_fields: Sequence[str],
        optional_fields: Sequence[str] = (),
    ) -> "GovernanceInput":
        reject_arbitrary_sql_fields(payload)
        values: dict[str, object] = {}
        for field in required_fields:
            value = payload.get(field)
            if value is None or (isinstance(value, str) and not value.strip()):
                raise DomainError("INVALID_TOOL_INPUT", f"{field} is required")
            values[field] = value
        for field in optional_fields:
            if field in payload:
                value = payload[field]
                if field == "expected_version" and (
                    isinstance(value, bool) or not isinstance(value, int) or value < 0
                ):
                    raise DomainError("INVALID_TOOL_INPUT", "expected_version must be non-negative")
                values[field] = value
        return cls(
            project_locator=ProjectLocator.from_mapping(payload),
            change_id=_required_uuid(payload, "change_id"),
            values=values,
            idempotency_key=_optional_text(payload.get("idempotency_key")),
        )


class GovernanceToolRepository(Protocol):
    def find_projects(
        self,
        *,
        project_id: UUID | None = None,
        project_name: str | None = None,
        local_path: str | None = None,
        gitlab_repository_url: str | None = None,
    ) -> Sequence[ProjectResolutionCandidate]: ...

    def approve_specification(
        self, project_id: UUID, request: GovernanceInput
    ) -> SpecArtifactSummary: ...

    def approve_task_plan(
        self, project_id: UUID, request: GovernanceInput
    ) -> SpecArtifactSummary: ...

    def find_idempotency_record(
        self, project_id: UUID, tool_name: str, idempotency_key: str
    ) -> StoredIdempotencyRecord | None: ...

    def save_idempotency_record(self, **kwargs: object) -> None: ...


def record_human_validation(
    payload: Mapping[str, object], *, repository: GovernanceToolRepository
) -> ResponseEnvelope:
    """Legacy API is deliberately disabled; only a trusted host can decide."""
    return ResponseEnvelope.from_error(
        DomainError(
            "HUMAN_VALIDATION_REQUIRED", "Human decisions require the internal host channel"
        )
    )


def approve_specification(
    payload: Mapping[str, object], *, repository: GovernanceToolRepository
) -> ResponseEnvelope:
    try:
        _reject_legacy_human_approval(payload)
        request = GovernanceInput.from_mapping(
            payload,
            required_fields=("specification_id",),
            optional_fields=("expected_version",),
        )
        return _write_response(
            payload,
            request,
            repository,
            lambda project_id: repository.approve_specification(project_id, request),
            tool_name="approve_specification",
            message="Specification approved",
            relations=("requirements->specification",),
        )
    except DomainError as error:
        return ResponseEnvelope.from_error(error)


def approve_task_plan(
    payload: Mapping[str, object], *, repository: GovernanceToolRepository
) -> ResponseEnvelope:
    try:
        _reject_legacy_human_approval(payload)
        request = GovernanceInput.from_mapping(
            payload,
            required_fields=("task_plan_id",),
            optional_fields=("expected_version",),
        )
        return _write_response(
            payload,
            request,
            repository,
            lambda project_id: repository.approve_task_plan(project_id, request),
            tool_name="approve_task_plan",
            message="Task plan approved",
            relations=("specification->task_plan",),
        )
    except DomainError as error:
        return ResponseEnvelope.from_error(error)


def create_amendment(
    payload: Mapping[str, object], *, repository: GovernanceToolRepository
) -> ResponseEnvelope:
    """Legacy combined write bypassed the requirement decision; fail closed."""
    return ResponseEnvelope.from_error(
        DomainError("HUMAN_VALIDATION_REQUIRED", "Approve the new requirement before a new spec")
    )


def _reject_legacy_human_approval(payload: Mapping[str, object]) -> None:
    if "human_validation_id" in payload:
        raise DomainError(
            "INVALID_TOOL_INPUT", "Spec and plan approvals do not accept human_validation_id"
        )


def _required_uuid(payload: Mapping[str, object], field: str) -> UUID:
    try:
        return UUID(str(payload[field]))
    except (KeyError, TypeError, ValueError) as exc:
        raise DomainError("INVALID_TOOL_INPUT", f"{field} must be a valid UUID") from exc


def _optional_text(value: object) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str) or not value.strip():
        raise DomainError("INVALID_TOOL_INPUT", "idempotency_key must be text when provided")
    return value
