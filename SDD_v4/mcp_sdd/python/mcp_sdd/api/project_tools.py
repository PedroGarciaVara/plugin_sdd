"""Domain-facing project/init API tool contracts and callables."""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Protocol
from uuid import UUID

from mcp_sdd.api.contracts import (
    ContractError,
    ProjectLocator,
    ProjectResolutionCandidate,
    ResponseEnvelope,
    reject_arbitrary_sql_fields,
    resolve_project_contract,
)
from mcp_sdd.db.session import run_repository_atomically
from mcp_sdd.domain.core import DomainError, ProjectStatus


@dataclass(frozen=True)
class ToolDescriptor:
    """Minimal catalog entry for a domain-facing MCP/API tool."""

    name: str
    description: str
    input_fields: tuple[str, ...]


@dataclass(frozen=True)
class RegisterProjectInput:
    """Input contract for registering a project in MCP-SDD."""

    name: str
    local_path: str
    gitlab_repository_url: str
    idempotency_key: str | None = None
    expected_version: int | None = None

    @classmethod
    def from_mapping(cls, payload: Mapping[str, object]) -> "RegisterProjectInput":
        reject_arbitrary_sql_fields(payload)
        name = _required_text(payload, "name")
        local_path = _required_text(payload, "local_path")
        gitlab_repository_url = _required_text(payload, "gitlab_repository_url")
        idempotency_key = _optional_text(payload.get("idempotency_key"))
        expected_version = _optional_int(payload.get("expected_version"), "expected_version")
        return cls(
            name=name,
            local_path=local_path,
            gitlab_repository_url=gitlab_repository_url,
            idempotency_key=idempotency_key,
            expected_version=expected_version,
        )


@dataclass(frozen=True)
class RegisteredProject:
    """Canonical project registration result returned by the repository."""

    project_id: UUID
    project_name: str
    local_path: str
    gitlab_repository_url: str | None
    status: ProjectStatus
    current_version: int


@dataclass(frozen=True)
class ProjectContextSummary:
    """Low-token project context returned by init tools."""

    project_id: UUID
    summary: str | None
    repository_root: str | None
    sdd_root: str | None


@dataclass(frozen=True)
class TestingCapabilitySummary:
    """Project-scoped testing capability returned by init tools."""

    project_id: UUID
    test_command: str | None
    lint_command: str | None
    migration_command: str | None
    strict_tdd: bool


class ProjectToolRepository(Protocol):
    """Persistence boundary required by project/init callables."""

    def register_project(self, request: RegisterProjectInput) -> RegisteredProject: ...

    def find_projects(
        self,
        *,
        project_id: UUID | None = None,
        project_name: str | None = None,
        local_path: str | None = None,
        gitlab_repository_url: str | None = None,
    ) -> Sequence[ProjectResolutionCandidate]: ...

    def get_project_context(self, project_id: UUID) -> ProjectContextSummary | None: ...

    def list_changes(self, project_id: UUID) -> Sequence[Mapping[str, object]]: ...

    def get_testing_capability(self, project_id: UUID) -> TestingCapabilitySummary | None: ...


PROJECT_INIT_TOOLS: tuple[ToolDescriptor, ...] = (
    ToolDescriptor(
        name="register_project",
        description="Register a project and return its canonical project identity.",
        input_fields=(
            "name",
            "local_path",
            "gitlab_repository_url",
            "idempotency_key",
            "expected_version",
        ),
    ),
    ToolDescriptor(
        name="resolve_project",
        description="Resolve a project locator into one canonical project identity.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
        ),
    ),
    ToolDescriptor(
        name="get_project_context",
        description="Return minimal context for one resolved project.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
        ),
    ),
    ToolDescriptor(
        name="list_changes",
        description="List SDD changes for one resolved project, without selecting one implicitly.",
        input_fields=("project_id", "project_name", "local_path", "gitlab_repository_url"),
    ),
    ToolDescriptor(
        name="get_testing_capability",
        description="Return project-scoped testing commands and strict TDD mode.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
        ),
    ),
)


def register_project(
    payload: Mapping[str, object],
    *,
    repository: ProjectToolRepository,
) -> ResponseEnvelope:
    """Register a project through the domain-facing repository boundary."""

    try:
        request = RegisterProjectInput.from_mapping(payload)
        project = run_repository_atomically(
            repository,
            lambda: repository.register_project(request),
        )
    except DomainError as error:
        return ResponseEnvelope.from_error(error)

    return ResponseEnvelope.success(
        project_id=project.project_id,
        current_version=project.current_version,
        message="Project registered",
        metadata={
            "project_name": project.project_name,
            "local_path": project.local_path,
            "gitlab_repository_url": project.gitlab_repository_url,
            "status": project.status,
        },
    )


def resolve_project(
    payload: Mapping[str, object],
    *,
    repository: ProjectToolRepository,
) -> ResponseEnvelope:
    """Resolve a project locator into canonical project identity."""

    try:
        candidate = _resolve_project(payload, repository)
    except DomainError as error:
        return ResponseEnvelope.from_error(error)

    return ResponseEnvelope.success(
        project_id=candidate.project_id,
        current_version=candidate.current_version,
        message="Project resolved",
        metadata={
            "project_name": candidate.project_name,
            "local_path": candidate.local_path,
            "gitlab_repository_url": candidate.gitlab_repository_url,
        },
    )


def get_project_context(
    payload: Mapping[str, object],
    *,
    repository: ProjectToolRepository,
) -> ResponseEnvelope:
    """Return minimal project-scoped context for an initialized project."""

    try:
        candidate = _resolve_project(payload, repository)
        context = repository.get_project_context(candidate.project_id)
    except DomainError as error:
        return ResponseEnvelope.from_error(error)

    return ResponseEnvelope.success(
        project_id=candidate.project_id,
        current_version=candidate.current_version,
        message="Project context resolved",
        metadata={
            "context": None
            if context is None
            else {
                "summary": context.summary,
                "repository_root": context.repository_root,
                "sdd_root": context.sdd_root,
            }
        },
    )


def list_changes(
    payload: Mapping[str, object],
    *,
    repository: ProjectToolRepository,
) -> ResponseEnvelope:
    """Return explicit change choices for a project; never infer an active change."""

    try:
        candidate = _resolve_project(payload, repository)
        changes = repository.list_changes(candidate.project_id)
    except DomainError as error:
        return ResponseEnvelope.from_error(error)

    return ResponseEnvelope.success(
        project_id=candidate.project_id,
        message="Project changes listed",
        metadata={"changes": tuple(changes)},
    )


def get_testing_capability(
    payload: Mapping[str, object],
    *,
    repository: ProjectToolRepository,
) -> ResponseEnvelope:
    """Return minimal testing capability for an initialized project."""

    try:
        candidate = _resolve_project(payload, repository)
        capability = repository.get_testing_capability(candidate.project_id)
    except DomainError as error:
        return ResponseEnvelope.from_error(error)

    return ResponseEnvelope.success(
        project_id=candidate.project_id,
        current_version=candidate.current_version,
        message="Testing capability resolved",
        metadata={
            "testing_capability": None
            if capability is None
            else {
                "test_command": capability.test_command,
                "lint_command": capability.lint_command,
                "migration_command": capability.migration_command,
                "strict_tdd": capability.strict_tdd,
            }
        },
    )


def _resolve_project(
    payload: Mapping[str, object],
    repository: ProjectToolRepository,
) -> ProjectResolutionCandidate:
    locator = ProjectLocator.from_mapping(payload)
    return resolve_project_contract(
        locator,
        repository.find_projects(**locator.locator_values),
    )


def _required_text(payload: Mapping[str, object], field_name: str) -> str:
    value = _optional_text(payload.get(field_name))
    if value is None:
        raise ContractError(
            "INVALID_TOOL_INPUT",
            f"{field_name} is required",
            blockers=(field_name,),
            recommended_next_tool="register_project",
        )
    return value


def _optional_text(value: object) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        raise ContractError(
            "INVALID_TOOL_INPUT",
            "Text input fields must be strings when provided",
            recommended_next_tool="register_project",
        )
    stripped = value.strip()
    return stripped or None


def _optional_int(value: object, field_name: str) -> int | None:
    if value is None:
        return None
    if not isinstance(value, int):
        raise ContractError(
            "INVALID_TOOL_INPUT",
            f"{field_name} must be an integer when provided",
            blockers=(field_name,),
            recommended_next_tool="register_project",
        )
    return value
