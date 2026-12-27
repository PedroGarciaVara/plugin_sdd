"""Domain-facing design and task/apply API tool contracts and callables."""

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

DESIGN_TASK_TOOLS: tuple[ToolDescriptor, ...] = (
    ToolDescriptor(
        name="create_architecture_decision",
        description="Create a project/change-scoped architecture decision.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "decision_key",
            "title",
            "context",
            "decision",
            "consequences",
            "status",
            "idempotency_key",
            "expected_version",
        ),
    ),
    ToolDescriptor(
        name="update_architecture_decision",
        description="Update an architecture decision with version conflict protection.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "architecture_decision_id",
            "title",
            "context",
            "decision",
            "consequences",
            "status",
            "idempotency_key",
            "expected_version",
        ),
    ),
    ToolDescriptor(
        name="get_architecture_decision",
        description="Return one current architecture decision.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "architecture_decision_id",
        ),
    ),
    ToolDescriptor(
        name="create_design_component",
        description="Create a design component for a change.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "component_key",
            "name",
            "responsibility",
            "interfaces",
            "idempotency_key",
        ),
    ),
    ToolDescriptor(
        name="create_design_constraint",
        description="Create a design constraint for a change.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "constraint_key",
            "description",
            "rationale",
            "enforcement_level",
            "idempotency_key",
        ),
    ),
    ToolDescriptor(
        name="record_risk",
        description="Record a design or delivery risk for a change.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "risk_key",
            "description",
            "impact",
            "likelihood",
            "mitigation",
            "status",
            "idempotency_key",
        ),
    ),
    ToolDescriptor(
        name="get_design_context",
        description="Return the minimal design-phase context package for one change.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
        ),
    ),
    ToolDescriptor(
        name="create_task_plan",
        description="Create a task plan from approved specifications.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "specification_id",
            "plan_key",
            "title",
            "objective",
            "status",
            "idempotency_key",
            "expected_version",
        ),
    ),
    ToolDescriptor(
        name="get_task_plan",
        description="Return one minimal task plan package.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "task_plan_id",
        ),
    ),
    ToolDescriptor(
        name="list_task_plans",
        description="List task plans linked to one specification within a change.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "specification_id",
        ),
    ),
    ToolDescriptor(
        name="create_task",
        description="Create an executable task contract under a task plan.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "task_plan_id",
            "specification_id",
            "task_key",
            "title",
            "objective",
            "input_artifacts",
            "expected_outputs",
            "in_scope",
            "out_of_scope",
            "required_skills",
            "implementation_notes",
            "acceptance_checks",
            "failure_handling",
            "traceability",
            "code_examples",
            "status",
            "idempotency_key",
            "expected_version",
        ),
    ),
    ToolDescriptor(
        name="update_task",
        description="Update an executable task contract with version conflict protection.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "task_id",
            "task_key",
            "title",
            "objective",
            "input_artifacts",
            "expected_outputs",
            "acceptance_checks",
            "traceability",
            "in_scope",
            "out_of_scope",
            "required_skills",
            "implementation_notes",
            "failure_handling",
            "code_examples",
            "task_plan_id",
            "specification_id",
            "status",
            "idempotency_key",
            "expected_version",
        ),
    ),
    ToolDescriptor(
        name="delete_task",
        description="Delete a task and its dependent task records with version protection.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "task_id",
            "expected_version",
            "idempotency_key",
        ),
    ),
    ToolDescriptor(
        name="create_subtask",
        description="Create a subtask under an executable task.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "task_id",
            "subtask_key",
            "title",
            "objective",
            "status",
            "position",
            "idempotency_key",
        ),
    ),
    ToolDescriptor(
        name="list_tasks",
        description="List tasks linked to one specification within a change.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "specification_id",
        ),
    ),
    ToolDescriptor(
        name="get_task",
        description="Return one task by ID within a change.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "task_id",
        ),
    ),
    ToolDescriptor(
        name="create_task_dependency",
        description="Create a typed dependency between two tasks.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "task_id",
            "depends_on_task_id",
            "dependency_type",
            "reason",
            "idempotency_key",
        ),
    ),
    ToolDescriptor(
        name="create_verification_step",
        description="Create a verification step linked to a task.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "task_id",
            "step_key",
            "description",
            "command",
            "expected_result",
            "status",
            "idempotency_key",
        ),
    ),
    ToolDescriptor(
        name="get_next_task",
        description="Return one executable task or actionable blockers.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "task_plan_id",
        ),
    ),
    ToolDescriptor(
        name="get_task_context",
        description="Return the minimal task context package for one task.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "task_id",
        ),
    ),
    ToolDescriptor(
        name="update_task_status",
        description="Update task execution status through domain rules.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "task_id",
            "status",
            "rejection_reason",
            "expected_version",
            "idempotency_key",
        ),
    ),
    ToolDescriptor(
        name="record_implementation_progress",
        description="Record apply-phase progress and evidence for a task.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "task_id",
            "status",
            "summary",
            "notes",
            "evidence",
            "idempotency_key",
        ),
    ),
)


@dataclass(frozen=True)
class ChangeScopedInput:
    """Base input for design and task/apply tools scoped to one change."""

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
    """Lookup input for a named artifact identifier field."""

    lookup_id: UUID

    @classmethod
    def from_mapping(
        cls,
        payload: Mapping[str, object],
        *,
        field_name: str,
    ) -> "ArtifactLookupInput":
        base = ChangeScopedInput.from_mapping(payload)
        return cls(
            project_locator=base.project_locator,
            change_id=base.change_id,
            lookup_id=_required_uuid(payload, field_name),
        )


@dataclass(frozen=True)
class TaskPlanScopedInput(ChangeScopedInput):
    """Input contract for task-plan scoped reads."""

    task_plan_id: UUID

    @classmethod
    def from_mapping(cls, payload: Mapping[str, object]) -> "TaskPlanScopedInput":
        base = ChangeScopedInput.from_mapping(payload)
        return cls(
            project_locator=base.project_locator,
            change_id=base.change_id,
            task_plan_id=_required_uuid(payload, "task_plan_id"),
        )


@dataclass(frozen=True)
class TaskStatusInput(ChangeScopedInput):
    """Input contract for task status transitions."""

    task_id: UUID
    status: str
    expected_version: int | None = None
    idempotency_key: str | None = None
    rejection_reason: str | None = None

    @classmethod
    def from_mapping(cls, payload: Mapping[str, object]) -> "TaskStatusInput":
        base = ChangeScopedInput.from_mapping(payload)
        return cls(
            project_locator=base.project_locator,
            change_id=base.change_id,
            task_id=_required_uuid(payload, "task_id"),
            status=_coerce_status_value(_required_text(payload, "status")),
            rejection_reason=_optional_text(payload.get("rejection_reason"), "rejection_reason"),
            expected_version=_optional_int(payload.get("expected_version"), "expected_version"),
            idempotency_key=_optional_text(payload.get("idempotency_key"), "idempotency_key"),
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
class DesignContext:
    """Minimal design-phase context for downstream task planning."""

    proposal: Mapping[str, object] | None
    specifications: tuple[Mapping[str, object], ...]
    business_rules: tuple[Mapping[str, object], ...]
    architecture_decisions: tuple[Mapping[str, object], ...]
    design_components: tuple[Mapping[str, object], ...]
    design_constraints: tuple[Mapping[str, object], ...]
    risks: tuple[Mapping[str, object], ...] = ()


@dataclass(frozen=True)
class TaskSummary:
    """Task contract summary used by next-task and task-context tools."""

    task_id: UUID
    task_key: str
    title: str
    objective: str
    status: str
    task_plan_id: UUID
    specification_id: UUID
    input_artifacts: tuple[Mapping[str, object], ...]
    expected_outputs: tuple[Mapping[str, object], ...]
    acceptance_checks: tuple[str, ...]
    traceability: tuple[Mapping[str, object], ...]
    current_version: int = 1


@dataclass(frozen=True)
class TaskDependencySummary:
    """Dependency edge used to decide whether a task is executable."""

    task_id: UUID
    depends_on_task_id: UUID
    depends_on_status: str
    dependency_type: str = "blocks"
    reason: str | None = None


@dataclass(frozen=True)
class TaskContextPackage:
    """Minimal task execution context for an apply agent."""

    task: Mapping[str, object]
    specification: Mapping[str, object] | None
    business_rules: tuple[Mapping[str, object], ...]
    acceptance_checks: tuple[str, ...]
    architecture_decisions: tuple[Mapping[str, object], ...]
    verification_steps: tuple[Mapping[str, object], ...]
    task_contexts: tuple[Mapping[str, object], ...] = ()
    chunks: tuple[Mapping[str, object], ...] = ()


@dataclass(frozen=True)
class NextTaskResult:
    """Resolved next executable task or blockers."""

    task: TaskSummary | None
    executable: bool
    blockers: tuple[str, ...] = ()
    reason: str | None = None


class DesignTaskToolRepository(Protocol):
    """Persistence boundary required by design and task/apply callables."""

    def find_projects(
        self,
        *,
        project_id: UUID | None = None,
        project_name: str | None = None,
        local_path: str | None = None,
        gitlab_repository_url: str | None = None,
    ) -> Sequence[ProjectResolutionCandidate]: ...

    def create_architecture_decision(
        self,
        project_id: UUID,
        request: DomainArtifactInput,
    ) -> ArtifactSummary: ...

    def update_architecture_decision(
        self,
        project_id: UUID,
        request: DomainArtifactInput,
    ) -> ArtifactSummary: ...

    def get_architecture_decision(
        self,
        project_id: UUID,
        change_id: UUID,
        architecture_decision_id: UUID,
    ) -> ArtifactSummary: ...

    def create_design_component(
        self,
        project_id: UUID,
        request: DomainArtifactInput,
    ) -> ArtifactSummary: ...

    def create_design_constraint(
        self,
        project_id: UUID,
        request: DomainArtifactInput,
    ) -> ArtifactSummary: ...

    def record_risk(self, project_id: UUID, request: DomainArtifactInput) -> ArtifactSummary: ...

    def get_design_context(self, project_id: UUID, change_id: UUID) -> DesignContext: ...

    def create_task_plan(
        self,
        project_id: UUID,
        request: DomainArtifactInput,
    ) -> ArtifactSummary: ...

    def get_task_plan(
        self,
        project_id: UUID,
        change_id: UUID,
        task_plan_id: UUID,
    ) -> ArtifactSummary: ...

    def list_task_plans(
        self,
        project_id: UUID,
        change_id: UUID,
        specification_id: UUID,
    ) -> Sequence[ArtifactSummary]: ...

    def create_task(self, project_id: UUID, request: DomainArtifactInput) -> ArtifactSummary: ...

    def update_task(self, project_id: UUID, request: DomainArtifactInput) -> ArtifactSummary: ...

    def delete_task(self, project_id: UUID, request: DomainArtifactInput) -> ArtifactSummary: ...

    def list_tasks_for_specification(
        self,
        project_id: UUID,
        change_id: UUID,
        specification_id: UUID,
    ) -> Sequence[ArtifactSummary]: ...

    def get_task(self, project_id: UUID, change_id: UUID, task_id: UUID) -> ArtifactSummary: ...

    def create_subtask(self, project_id: UUID, request: DomainArtifactInput) -> ArtifactSummary: ...

    def create_task_dependency(
        self,
        project_id: UUID,
        request: DomainArtifactInput,
    ) -> ArtifactSummary: ...

    def create_verification_step(
        self,
        project_id: UUID,
        request: DomainArtifactInput,
    ) -> ArtifactSummary: ...

    def list_tasks(
        self,
        project_id: UUID,
        change_id: UUID,
        task_plan_id: UUID,
    ) -> Sequence[TaskSummary]: ...

    def list_task_dependencies(
        self,
        project_id: UUID,
        change_id: UUID,
        task_plan_id: UUID,
    ) -> Sequence[TaskDependencySummary]: ...

    def get_task_context(
        self,
        project_id: UUID,
        change_id: UUID,
        task_id: UUID,
    ) -> TaskContextPackage: ...

    def list_open_findings(
        self,
        project_id: UUID,
        change_id: UUID,
        task_id: UUID | None = None,
    ) -> Sequence[FindingRef]: ...

    def update_task_status(self, project_id: UUID, request: TaskStatusInput) -> ArtifactSummary: ...

    def record_implementation_progress(
        self,
        project_id: UUID,
        request: DomainArtifactInput,
    ) -> ArtifactSummary: ...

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


def create_architecture_decision(
    payload: Mapping[str, object],
    *,
    repository: DesignTaskToolRepository,
) -> ResponseEnvelope:
    return _write_tool(
        payload,
        repository=repository,
        tool_name="create_architecture_decision",
        required_fields=("decision_key", "title", "context", "decision"),
        optional_fields=("consequences", "status", "idempotency_key", "expected_version"),
        operation=lambda project_id, request: repository.create_architecture_decision(
            project_id,
            request,
        ),
        message="Architecture decision created",
    )


def update_architecture_decision(
    payload: Mapping[str, object],
    *,
    repository: DesignTaskToolRepository,
) -> ResponseEnvelope:
    return _write_tool(
        payload,
        repository=repository,
        tool_name="update_architecture_decision",
        required_fields=("architecture_decision_id", "title", "context", "decision"),
        optional_fields=("consequences", "status", "expected_version", "idempotency_key"),
        operation=lambda project_id, request: repository.update_architecture_decision(
            project_id,
            request,
        ),
        message="Architecture decision updated",
    )


def get_architecture_decision(
    payload: Mapping[str, object],
    *,
    repository: DesignTaskToolRepository,
) -> ResponseEnvelope:
    return _read_artifact_tool(
        payload,
        repository=repository,
        lookup_field="architecture_decision_id",
        operation=lambda project_id, request: repository.get_architecture_decision(
            project_id,
            request.change_id,
            request.lookup_id,
        ),
        message="Architecture decision resolved",
    )


def create_design_component(
    payload: Mapping[str, object],
    *,
    repository: DesignTaskToolRepository,
) -> ResponseEnvelope:
    return _write_tool(
        payload,
        repository=repository,
        tool_name="create_design_component",
        required_fields=("component_key", "name", "responsibility"),
        optional_fields=("interfaces", "idempotency_key"),
        operation=lambda project_id, request: repository.create_design_component(
            project_id,
            request,
        ),
        message="Design component created",
    )


def create_design_constraint(
    payload: Mapping[str, object],
    *,
    repository: DesignTaskToolRepository,
) -> ResponseEnvelope:
    return _write_tool(
        payload,
        repository=repository,
        tool_name="create_design_constraint",
        required_fields=("constraint_key", "description"),
        optional_fields=("rationale", "enforcement_level", "idempotency_key"),
        operation=lambda project_id, request: repository.create_design_constraint(
            project_id,
            request,
        ),
        message="Design constraint created",
    )


def record_risk(
    payload: Mapping[str, object],
    *,
    repository: DesignTaskToolRepository,
) -> ResponseEnvelope:
    return _write_tool(
        payload,
        repository=repository,
        tool_name="record_risk",
        required_fields=("risk_key", "description", "impact"),
        optional_fields=("likelihood", "mitigation", "status", "idempotency_key"),
        operation=lambda project_id, request: repository.record_risk(project_id, request),
        message="Risk recorded",
    )


def get_design_context(
    payload: Mapping[str, object],
    *,
    repository: DesignTaskToolRepository,
) -> ResponseEnvelope:
    project_id: UUID | None = None
    change_id: UUID | None = None
    try:
        request = ChangeScopedInput.from_mapping(payload)
        change_id = request.change_id
        project_id = _resolve_project(request.project_locator, repository).project_id
        context = repository.get_design_context(project_id, request.change_id)
    except DomainError as error:
        return ResponseEnvelope.from_error(error, project_id=project_id, change_id=change_id)

    return ResponseEnvelope.success(
        project_id=project_id,
        change_id=change_id,
        message="Design context resolved",
        metadata={
            "proposal": context.proposal,
            "specifications": context.specifications,
            "business_rules": context.business_rules,
            "architecture_decisions": context.architecture_decisions,
            "design_components": context.design_components,
            "design_constraints": context.design_constraints,
            "risks": context.risks,
        },
    )


def create_task_plan(
    payload: Mapping[str, object],
    *,
    repository: DesignTaskToolRepository,
) -> ResponseEnvelope:
    return _write_tool(
        payload,
        repository=repository,
        tool_name="create_task_plan",
        required_fields=("specification_id", "plan_key", "title", "objective"),
        optional_fields=("status", "idempotency_key", "expected_version"),
        operation=lambda project_id, request: repository.create_task_plan(project_id, request),
        message="Task plan created",
        relations=("specification->task_plan",),
    )


def get_task_plan(
    payload: Mapping[str, object],
    *,
    repository: DesignTaskToolRepository,
) -> ResponseEnvelope:
    return _read_artifact_tool(
        payload,
        repository=repository,
        lookup_field="task_plan_id",
        operation=lambda project_id, request: repository.get_task_plan(
            project_id,
            request.change_id,
            request.lookup_id,
        ),
        message="Task plan resolved",
    )


def list_task_plans(
    payload: Mapping[str, object],
    *,
    repository: DesignTaskToolRepository,
) -> ResponseEnvelope:
    return _list_specification_artifacts(
        payload,
        repository=repository,
        collection_name="task_plans",
        operation=lambda project_id, change_id, specification_id: repository.list_task_plans(
            project_id, change_id, specification_id
        ),
    )


def list_tasks(
    payload: Mapping[str, object],
    *,
    repository: DesignTaskToolRepository,
) -> ResponseEnvelope:
    return _list_specification_artifacts(
        payload,
        repository=repository,
        collection_name="tasks",
        operation=lambda project_id, change_id, specification_id: (
            repository.list_tasks_for_specification(project_id, change_id, specification_id)
        ),
    )


def get_task(
    payload: Mapping[str, object],
    *,
    repository: DesignTaskToolRepository,
) -> ResponseEnvelope:
    return _read_artifact_tool(
        payload,
        repository=repository,
        lookup_field="task_id",
        operation=lambda project_id, request: repository.get_task(
            project_id, request.change_id, request.lookup_id
        ),
        message="Task resolved",
    )


def create_task(
    payload: Mapping[str, object],
    *,
    repository: DesignTaskToolRepository,
) -> ResponseEnvelope:
    return _write_tool(
        payload,
        repository=repository,
        tool_name="create_task",
        required_fields=(
            "task_plan_id",
            "specification_id",
            "task_key",
            "title",
            "objective",
            "input_artifacts",
            "expected_outputs",
            "acceptance_checks",
            "traceability",
        ),
        optional_fields=(
            "status",
            "in_scope",
            "out_of_scope",
            "required_skills",
            "implementation_notes",
            "failure_handling",
            "code_examples",
            "idempotency_key",
            "expected_version",
        ),
        operation=lambda project_id, request: repository.create_task(project_id, request),
        message="Task created",
        relations=("task_plan->task", "specification->task"),
    )


def update_task(
    payload: Mapping[str, object],
    *,
    repository: DesignTaskToolRepository,
) -> ResponseEnvelope:
    return _write_tool(
        payload,
        repository=repository,
        tool_name="update_task",
        required_fields=("task_id", "expected_version"),
        optional_fields=(
            "task_key",
            "title",
            "objective",
            "input_artifacts",
            "expected_outputs",
            "in_scope",
            "out_of_scope",
            "required_skills",
            "implementation_notes",
            "acceptance_checks",
            "failure_handling",
            "traceability",
            "code_examples",
            "task_plan_id",
            "specification_id",
            "status",
            "idempotency_key",
        ),
        operation=lambda project_id, request: repository.update_task(project_id, request),
        message="Task updated",
    )


def delete_task(
    payload: Mapping[str, object], *, repository: DesignTaskToolRepository
) -> ResponseEnvelope:
    return _write_tool(
        payload,
        repository=repository,
        tool_name="delete_task",
        required_fields=("task_id", "expected_version"),
        optional_fields=("idempotency_key",),
        operation=lambda project_id, request: repository.delete_task(project_id, request),
        message="Task deleted",
    )


def create_subtask(
    payload: Mapping[str, object],
    *,
    repository: DesignTaskToolRepository,
) -> ResponseEnvelope:
    return _write_tool(
        payload,
        repository=repository,
        tool_name="create_subtask",
        required_fields=("task_id", "subtask_key", "title", "objective"),
        optional_fields=("status", "position", "idempotency_key"),
        operation=lambda project_id, request: repository.create_subtask(project_id, request),
        message="Subtask created",
        relations=("task->subtask",),
    )


def create_task_dependency(
    payload: Mapping[str, object],
    *,
    repository: DesignTaskToolRepository,
) -> ResponseEnvelope:
    return _write_tool(
        payload,
        repository=repository,
        tool_name="create_task_dependency",
        required_fields=("task_id", "depends_on_task_id"),
        optional_fields=("dependency_type", "reason", "idempotency_key"),
        operation=lambda project_id, request: repository.create_task_dependency(
            project_id,
            request,
        ),
        message="Task dependency created",
        relations=("task->task_dependency",),
    )


def create_verification_step(
    payload: Mapping[str, object],
    *,
    repository: DesignTaskToolRepository,
) -> ResponseEnvelope:
    return _write_tool(
        payload,
        repository=repository,
        tool_name="create_verification_step",
        required_fields=("task_id", "step_key", "description", "expected_result"),
        optional_fields=("command", "status", "idempotency_key"),
        operation=lambda project_id, request: repository.create_verification_step(
            project_id,
            request,
        ),
        message="Verification step created",
        relations=("task->verification_step",),
    )


def get_next_task(
    payload: Mapping[str, object],
    *,
    repository: DesignTaskToolRepository,
) -> ResponseEnvelope:
    project_id: UUID | None = None
    change_id: UUID | None = None
    try:
        request = TaskPlanScopedInput.from_mapping(payload)
        change_id = request.change_id
        project_id = _resolve_project(request.project_locator, repository).project_id
        result = _select_next_task(
            repository.list_tasks(project_id, request.change_id, request.task_plan_id),
            repository.list_task_dependencies(project_id, request.change_id, request.task_plan_id),
        )
    except DomainError as error:
        return ResponseEnvelope.from_error(error, project_id=project_id, change_id=change_id)

    return ResponseEnvelope.success(
        project_id=project_id,
        change_id=change_id,
        current_version=None if result.task is None else result.task.current_version,
        message=result.reason or "Next task resolved",
        metadata={
            "executable": result.executable,
            "task": None if result.task is None else _task_summary(result.task),
            "blockers": result.blockers,
        },
    )


def get_task_context(
    payload: Mapping[str, object],
    *,
    repository: DesignTaskToolRepository,
) -> ResponseEnvelope:
    project_id: UUID | None = None
    change_id: UUID | None = None
    try:
        request = ArtifactLookupInput.from_mapping(payload, field_name="task_id")
        change_id = request.change_id
        project_id = _resolve_project(request.project_locator, repository).project_id
        context = repository.get_task_context(project_id, request.change_id, request.lookup_id)
    except DomainError as error:
        return ResponseEnvelope.from_error(error, project_id=project_id, change_id=change_id)

    return ResponseEnvelope.success(
        project_id=project_id,
        change_id=change_id,
        message="Task context resolved",
        metadata={
            "task": context.task,
            "specification": context.specification,
            "business_rules": context.business_rules,
            "acceptance_checks": context.acceptance_checks,
            "architecture_decisions": context.architecture_decisions,
            "verification_steps": context.verification_steps,
            "task_contexts": context.task_contexts,
            "chunks": context.chunks,
        },
    )


def update_task_status(
    payload: Mapping[str, object],
    *,
    repository: DesignTaskToolRepository,
) -> ResponseEnvelope:
    project_id: UUID | None = None
    change_id: UUID | None = None
    try:
        request = TaskStatusInput.from_mapping(payload)
        change_id = request.change_id
        project_id = _resolve_write_project(request.project_locator, repository).project_id
        idempotency_key = require_idempotency_key(request.idempotency_key)

        def execute() -> ResponseEnvelope:
            if request.status == "done":
                ensure_no_open_critical_findings(
                    list(
                        repository.list_open_findings(
                            project_id,
                            request.change_id,
                            request.task_id,
                        )
                    ),
                    project_id=project_id,
                    change_id=request.change_id,
                    task_id=request.task_id,
                )
            artifact = repository.update_task_status(project_id, request)
            return ResponseEnvelope.success(
                project_id=project_id,
                change_id=change_id,
                artifacts=(_artifact_reference(artifact),),
                current_version=artifact.current_version,
                message="Task status updated",
                metadata=artifact.summary,
            )

        return _idempotent_response(
            repository=repository,
            project_id=project_id,
            tool_name="update_task_status",
            idempotency_key=idempotency_key,
            payload=payload,
            execute=execute,
        )
    except DomainError as error:
        return ResponseEnvelope.from_error(error, project_id=project_id, change_id=change_id)


def record_implementation_progress(
    payload: Mapping[str, object],
    *,
    repository: DesignTaskToolRepository,
) -> ResponseEnvelope:
    return _write_tool(
        payload,
        repository=repository,
        tool_name="record_implementation_progress",
        required_fields=("task_id", "status", "summary"),
        optional_fields=("notes", "evidence", "idempotency_key"),
        operation=lambda project_id, request: repository.record_implementation_progress(
            project_id,
            request,
        ),
        message="Implementation progress recorded",
        relations=("task->implementation_progress",),
    )


def _write_tool(
    payload: Mapping[str, object],
    *,
    repository: DesignTaskToolRepository,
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
            return ResponseEnvelope.success(
                project_id=project_id,
                change_id=change_id,
                artifacts=(_artifact_reference(artifact),),
                current_version=artifact.current_version,
                relations=relations,
                message=message,
                metadata=artifact.summary,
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


def _idempotent_response(
    *,
    repository: DesignTaskToolRepository,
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


def _read_artifact_tool(
    payload: Mapping[str, object],
    *,
    repository: DesignTaskToolRepository,
    lookup_field: str,
    operation: object,
    message: str,
) -> ResponseEnvelope:
    project_id: UUID | None = None
    change_id: UUID | None = None
    try:
        request = ArtifactLookupInput.from_mapping(payload, field_name=lookup_field)
        change_id = request.change_id
        project_id = _resolve_project(request.project_locator, repository).project_id
        artifact = operation(project_id, request)
    except DomainError as error:
        return ResponseEnvelope.from_error(error, project_id=project_id, change_id=change_id)

    return ResponseEnvelope.success(
        project_id=project_id,
        change_id=change_id,
        artifacts=(_artifact_reference(artifact),),
        current_version=artifact.current_version,
        message=message,
        metadata=artifact.summary,
    )


def _list_specification_artifacts(
    payload: Mapping[str, object],
    *,
    repository: DesignTaskToolRepository,
    collection_name: str,
    operation: Callable[[UUID, UUID, UUID], Sequence[ArtifactSummary]],
) -> ResponseEnvelope:
    project_id: UUID | None = None
    change_id: UUID | None = None
    try:
        request = ChangeScopedInput.from_mapping(payload)
        change_id = request.change_id
        specification_id = _required_uuid(payload, "specification_id")
        project_id = _resolve_project(request.project_locator, repository).project_id
        artifacts = tuple(operation(project_id, change_id, specification_id))
    except DomainError as error:
        return ResponseEnvelope.from_error(error, project_id=project_id, change_id=change_id)

    return ResponseEnvelope.success(
        project_id=project_id,
        change_id=change_id,
        artifacts=tuple(_artifact_reference(item) for item in artifacts),
        message=f"{collection_name} listed",
        metadata={collection_name: tuple(item.summary for item in artifacts)},
    )


def _select_next_task(
    tasks: Sequence[TaskSummary],
    dependencies: Sequence[TaskDependencySummary],
) -> NextTaskResult:
    if not tasks:
        return NextTaskResult(
            task=None,
            executable=False,
            blockers=("TASK_PLAN_NOT_FOUND",),
            reason="Task plan has no tasks",
        )

    dependencies_by_task: dict[UUID, list[TaskDependencySummary]] = {}
    for dependency in dependencies:
        dependencies_by_task.setdefault(dependency.task_id, []).append(dependency)

    blocked: list[str] = []
    for task in tasks:
        if task.status != "ready":
            continue
        unsatisfied = [
            dependency
            for dependency in dependencies_by_task.get(task.task_id, [])
            if dependency.depends_on_status != "done"
        ]
        if not unsatisfied:
            return NextTaskResult(task=task, executable=True)
        blocked.extend(str(dependency.depends_on_task_id) for dependency in unsatisfied)

    if blocked:
        return NextTaskResult(
            task=None,
            executable=False,
            blockers=tuple(blocked),
            reason="Ready tasks are blocked by unfinished dependencies",
        )
    return NextTaskResult(
        task=None,
        executable=False,
        blockers=("NO_READY_TASK",),
        reason="No ready task is executable",
    )


def _task_summary(task: TaskSummary) -> Mapping[str, object]:
    return {
        "task_id": str(task.task_id),
        "task_key": task.task_key,
        "title": task.title,
        "objective": task.objective,
        "status": task.status,
        "task_plan_id": str(task.task_plan_id),
        "specification_id": str(task.specification_id),
        "input_artifacts": task.input_artifacts,
        "expected_outputs": task.expected_outputs,
        "acceptance_checks": task.acceptance_checks,
        "traceability": task.traceability,
    }


def _artifact_reference(artifact: ArtifactSummary) -> ArtifactReference:
    return ArtifactReference(
        artifact_id=artifact.artifact_id,
        artifact_type=artifact.artifact_type,
        current_version=artifact.current_version,
    )


def _resolve_project(
    locator: ProjectLocator,
    repository: DesignTaskToolRepository,
) -> ProjectResolutionCandidate:
    return resolve_project_contract(
        locator,
        repository.find_projects(**locator.locator_values),
    )


def _resolve_write_project(
    locator: ProjectLocator,
    repository: DesignTaskToolRepository,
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
            recommended_next_tool="get_task_context",
        )
    return value


def _coerce_domain_value(value: object, field_name: str) -> object:
    if field_name.endswith("_id"):
        return _coerce_uuid_value(value, field_name)
    if field_name == "expected_version":
        return _coerce_int_value(value, field_name)
    if field_name == "status":
        return _coerce_status_value(value)
    if field_name in {
        "input_artifacts",
        "expected_outputs",
        "traceability",
        "failure_handling",
        "code_examples",
        "evidence",
        "interfaces",
    }:
        return _coerce_mapping_tuple(value, field_name)
    if field_name in {"acceptance_checks", "in_scope", "out_of_scope", "required_skills"}:
        return _coerce_text_tuple(value, field_name)
    if field_name == "implementation_notes":
        if value is None or isinstance(value, str):
            return value
        raise ContractError(
            "INVALID_TOOL_INPUT",
            "implementation_notes must be text or null",
            blockers=(field_name,),
        )
    if field_name in {"notes", "consequences"}:
        return _coerce_optional_text_tuple(value, field_name)
    return value


def _coerce_uuid_value(value: object, field_name: str) -> UUID:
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
                recommended_next_tool="get_task_context",
            ) from exc
    raise ContractError(
        "INVALID_TOOL_INPUT",
        f"{field_name} must be a valid UUID string",
        blockers=(field_name,),
        recommended_next_tool="get_task_context",
    )


def _coerce_int_value(value: object, field_name: str) -> int:
    if isinstance(value, int) and not isinstance(value, bool):
        return value
    raise ContractError(
        "INVALID_TOOL_INPUT",
        f"{field_name} must be an integer",
        blockers=(field_name,),
        recommended_next_tool="get_task_context",
    )


def _coerce_status_value(value: object) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ContractError(
            "INVALID_TOOL_INPUT",
            "status must be a non-empty string",
            blockers=("status",),
            recommended_next_tool="get_task_context",
        )
    status = value.strip()
    allowed_statuses = {
        "draft",
        "proposed",
        "approved",
        "rejected",
        "ready",
        "pending_validation",
        "test_failed",
        "blocked",
        "in_progress",
        "done",
        "skipped",
        "failed",
        "open",
        "mitigated",
        "accepted",
    }
    if status not in allowed_statuses:
        raise ContractError(
            "INVALID_TOOL_INPUT",
            "status is not valid for design/task tools",
            blockers=("status",),
            recommended_next_tool="get_task_context",
        )
    return status


def _coerce_mapping_tuple(value: object, field_name: str) -> tuple[Mapping[str, object], ...]:
    if not isinstance(value, Sequence) or isinstance(value, (str, bytes)):
        raise ContractError(
            "INVALID_TOOL_INPUT",
            f"{field_name} must be a list of objects",
            blockers=(field_name,),
            recommended_next_tool="get_task_context",
        )
    items = []
    for item in value:
        if not isinstance(item, Mapping):
            raise ContractError(
                "INVALID_TOOL_INPUT",
                f"{field_name} must contain only objects",
                blockers=(field_name,),
                recommended_next_tool="get_task_context",
            )
        items.append(dict(item))
    return tuple(items)


def _coerce_text_tuple(value: object, field_name: str) -> tuple[str, ...]:
    if not isinstance(value, Sequence) or isinstance(value, (str, bytes)):
        raise ContractError(
            "INVALID_TOOL_INPUT",
            f"{field_name} must be a list of strings",
            blockers=(field_name,),
            recommended_next_tool="get_task_context",
        )
    items = []
    for item in value:
        if not isinstance(item, str) or not item.strip():
            raise ContractError(
                "INVALID_TOOL_INPUT",
                f"{field_name} must contain only non-empty strings",
                blockers=(field_name,),
                recommended_next_tool="get_task_context",
            )
        items.append(item.strip())
    return tuple(items)


def _coerce_optional_text_tuple(value: object, field_name: str) -> tuple[str, ...]:
    if value is None:
        return ()
    if isinstance(value, str):
        return (value.strip(),) if value.strip() else ()
    return _coerce_text_tuple(value, field_name)


def _required_text(payload: Mapping[str, object], field_name: str) -> str:
    value = payload.get(field_name)
    if not isinstance(value, str) or not value.strip():
        raise ContractError(
            "INVALID_TOOL_INPUT",
            f"{field_name} is required",
            blockers=(field_name,),
            recommended_next_tool="get_task_context",
        )
    return value.strip()


def _optional_text(value: object, field_name: str) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        raise ContractError(
            "INVALID_TOOL_INPUT",
            f"{field_name} must be a string when provided",
            blockers=(field_name,),
            recommended_next_tool="get_task_context",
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
                recommended_next_tool="get_task_context",
            ) from exc
    raise ContractError(
        "INVALID_TOOL_INPUT",
        f"{field_name} is required",
        blockers=(field_name,),
        recommended_next_tool="get_task_context",
    )


def _optional_int(value: object, field_name: str) -> int | None:
    if value is None:
        return None
    if not isinstance(value, int):
        raise ContractError(
            "INVALID_TOOL_INPUT",
            f"{field_name} must be an integer when provided",
            blockers=(field_name,),
            recommended_next_tool="get_task_context",
        )
    return value


# Catalog proposals are deliberately separate from trusted preparation/results.
DESIGN_TASK_TOOLS += (
    ToolDescriptor(
        name="propose_task_test",
        description="Create an immutable test revision for a task; does not authorize execution.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "task_id",
            "test_key",
            "expected_revision",
            "idempotency_key",
            "definition",
        ),
    ),
    ToolDescriptor(
        name="list_task_tests",
        description="List test revision history for a project/change-scoped task.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "task_id",
        ),
    ),
)


def _test_catalog_tool(payload, repository, *, write):
    from mcp_sdd.verification_catalog import TestCatalogService

    project_id = change_id = None
    try:
        reject_arbitrary_sql_fields(payload)
        locator = ProjectLocator.from_mapping(payload)
        resolver = _resolve_write_project if write else _resolve_project
        project_id = resolver(locator, repository).project_id
        change_id = _required_uuid(payload, "change_id")
        task_id = _required_uuid(payload, "task_id")
        service = TestCatalogService(repository.session)
        if write:

            def operation():
                repository._require_current_requirement_approval(project_id, change_id)
                return service.propose(
                    project_id,
                    change_id,
                    task_id,
                    test_key=_required_text(payload, "test_key"),
                    expected_revision=payload.get("expected_revision"),
                    request_key=_required_text(payload, "idempotency_key"),
                    definition=payload.get("definition"),
                )

            value = run_repository_atomically(repository, operation)
            return ResponseEnvelope.success(
                project_id=project_id,
                change_id=change_id,
                current_version=value["revision"],
                metadata=value,
                message="Test proposed; preparation has not been assessed",
            )
        return ResponseEnvelope.success(
            project_id=project_id,
            change_id=change_id,
            metadata={"tests": service.list(project_id, change_id, task_id)},
        )
    except DomainError as error:
        return ResponseEnvelope.from_error(error, project_id=project_id, change_id=change_id)
    except (ValueError, TypeError) as error:
        return ResponseEnvelope.error(
            error_code="INVALID_TOOL_INPUT",
            message=str(error),
            project_id=project_id,
            change_id=change_id,
        )


def propose_task_test(payload, *, repository):
    """Propose a versioned test contract without creating trusted evidence."""
    return _test_catalog_tool(payload, repository, write=True)


def list_task_tests(payload, *, repository):
    """Return immutable test history; no status transitions occur."""
    return _test_catalog_tool(payload, repository, write=False)
