"""Core domain invariants shared by persistence and MCP tools."""

from dataclasses import dataclass
from typing import Literal
from uuid import UUID

from mcp_sdd.domain.errors import (
    CHANGE_NOT_FOUND,  # noqa: F401 - re-exported for compatibility
    CHANGE_PHASE_BLOCKED,
    CHANGE_PHASE_NOT_FOUND,
    CROSS_PROJECT_RELATION_FORBIDDEN,
    HUMAN_VALIDATION_REQUIRED,
    INVALID_STATE_TRANSITION,
    OPEN_BLOCKING_QUESTIONS,  # noqa: F401 - re-exported for compatibility
    OPEN_CRITICAL_FINDINGS,
    PHASE_OUTPUT_ARTIFACTS_REQUIRED,
    PROJECT_NOT_ACTIVE,
    PROJECT_NOT_FOUND,
    REQUIREMENT_NOT_FOUND,  # noqa: F401 - re-exported for compatibility
    SDD_FLOW_COMPLETE,
    SPECIFICATION_NOT_APPROVED,
    SPECIFICATION_NOT_FOUND,
    TASK_CONTRACT_INCOMPLETE,
    TASK_PLAN_NOT_FOUND,
    TASK_PLAN_SPECIFICATION_MISMATCH,
    VERSION_CONFLICT,
    get_error_definition,
)

ProjectStatus = Literal["active", "archived", "disabled"]
ChangePhaseStatus = Literal["not_started", "in_progress", "blocked", "completed", "superseded"]
SddPhase = Literal[
    "init",
    "explore",
    "propose",
    "spec",
    "design",
    "tasks",
    "apply",
    "verify",
    "archive",
]
ApprovalStatus = Literal["draft", "approved", "rejected"]
PlanStatus = Literal["draft", "approved", "active", "blocked", "superseded"]

SDD_PHASE_SEQUENCE: tuple[SddPhase, ...] = (
    "init",
    "explore",
    "propose",
    "spec",
    "design",
    "tasks",
    "apply",
    "verify",
    "archive",
)


class DomainError(ValueError):
    """Domain-level validation failure with a stable error code."""

    def __init__(self, error_code: str, message: str | None = None) -> None:
        definition = get_error_definition(error_code)
        resolved_message = (
            message
            if message is not None
            else definition.default_message
            if definition is not None
            else error_code
        )
        super().__init__(resolved_message)
        self.error_code = error_code


@dataclass(frozen=True)
class ProjectRef:
    project_id: UUID
    status: ProjectStatus


@dataclass(frozen=True)
class ArtifactRef:
    artifact_id: UUID
    project_id: UUID
    current_version: int


@dataclass(frozen=True)
class SpecificationRef:
    specification_id: UUID
    project_id: UUID
    change_id: UUID
    status: ApprovalStatus
    current_version: int = 0


@dataclass(frozen=True)
class TaskPlanRef:
    task_plan_id: UUID
    project_id: UUID
    change_id: UUID
    specification_id: UUID
    status: PlanStatus
    current_version: int = 0


@dataclass(frozen=True)
class HumanValidationRef:
    event_id: UUID
    project_id: UUID
    change_id: UUID
    phase: SddPhase
    actor_logical: str
    result: str


TaskStatus = Literal[
    "draft",
    "ready",
    "in_progress",
    "blocked",
    "pending_validation",
    "done",
    "test_failed",
    "rejected",
    "skipped",
]
ChangeStatus = Literal["draft", "active", "blocked", "completed", "archived"]


@dataclass(frozen=True)
class TaskRef:
    task_id: UUID
    project_id: UUID
    change_id: UUID
    status: TaskStatus
    input_artifacts: list[dict[str, object]]
    expected_outputs: list[dict[str, object]]
    acceptance_checks: list[str]
    traceability: list[dict[str, object]]
    current_version: int = 0


@dataclass(frozen=True)
class ChangeRef:
    change_id: UUID
    project_id: UUID
    status: ChangeStatus
    current_version: int = 0


@dataclass(frozen=True)
class FindingRef:
    finding_id: UUID
    project_id: UUID
    change_id: UUID
    task_id: UUID | None
    severity: str
    status: str


@dataclass(frozen=True)
class ChangePhaseRef:
    phase: SddPhase
    status: ChangePhaseStatus
    output_artifacts: list[dict[str, object]]
    blocking_reason: str | None = None
    current_version: int = 0


@dataclass(frozen=True)
class NextSddPhase:
    phase: SddPhase | None
    executable: bool
    blocking_code: str | None = None
    message: str | None = None


def ensure_project_can_write(project: ProjectRef | None) -> ProjectRef:
    if project is None:
        raise DomainError(PROJECT_NOT_FOUND, "Project does not exist")
    if project.status != "active":
        raise DomainError(PROJECT_NOT_ACTIVE, "Project is not active for writes")
    return project


def next_artifact_version(artifact: ArtifactRef, expected_version: int) -> int:
    if artifact.current_version != expected_version:
        raise DomainError(
            VERSION_CONFLICT,
            "Artifact version does not match expected_version",
        )
    return expected_version + 1


def ensure_expected_version(current_version: int, expected_version: int | None) -> int:
    """Validate an optimistic-lock token and return the next version."""

    if expected_version is None:
        return current_version + 1
    if current_version != expected_version:
        raise DomainError(
            VERSION_CONFLICT,
            "Artifact version does not match expected_version",
        )
    return expected_version + 1


def ensure_task_contract_complete(task: TaskRef) -> None:
    if (
        not task.input_artifacts
        or not task.expected_outputs
        or not task.acceptance_checks
        or not task.traceability
    ):
        raise DomainError(
            TASK_CONTRACT_INCOMPLETE,
            "Task cannot become ready without inputs, outputs, checks, and traceability",
        )


def transition_specification(
    specification: SpecificationRef,
    status: ApprovalStatus,
    *,
    requirements_approved: bool = False,
    open_blocking_questions: bool = False,
) -> SpecificationRef:
    if status == "approved":
        if not requirements_approved:
            raise DomainError(HUMAN_VALIDATION_REQUIRED)
        if open_blocking_questions:
            raise DomainError(OPEN_BLOCKING_QUESTIONS)
    if specification.status == "approved" and status == "draft":
        raise DomainError(
            INVALID_STATE_TRANSITION,
            "Approved specifications cannot return to draft",
        )
    if specification.status == status:
        return specification
    return SpecificationRef(
        specification_id=specification.specification_id,
        project_id=specification.project_id,
        change_id=specification.change_id,
        status=status,
        current_version=specification.current_version + 1,
    )


def ensure_human_validation(
    validation: HumanValidationRef | None,
    *,
    project_id: UUID,
    change_id: UUID,
    phase: SddPhase,
) -> HumanValidationRef:
    if validation is None or validation.result not in {"approved", "validated"}:
        raise DomainError(HUMAN_VALIDATION_REQUIRED)
    if (
        validation.project_id != project_id
        or validation.change_id != change_id
        or validation.phase != phase
    ):
        raise DomainError(
            HUMAN_VALIDATION_REQUIRED,
            "Human validation must belong to the same project, change, and phase",
        )
    if not validation.actor_logical.strip():
        raise DomainError(HUMAN_VALIDATION_REQUIRED, "Human validation actor is required")
    return validation


def transition_task_plan(
    task_plan: TaskPlanRef,
    status: PlanStatus,
    *,
    requirements_approved: bool = False,
    specification_approved: bool = False,
) -> TaskPlanRef:
    if status in {"approved", "active"} and not requirements_approved:
        raise DomainError(HUMAN_VALIDATION_REQUIRED, "Current requirements need approval")
    if status in {"approved", "active"} and not specification_approved:
        raise DomainError(SPECIFICATION_NOT_APPROVED)
    if task_plan.status == "superseded" and status != "superseded":
        raise DomainError(INVALID_STATE_TRANSITION, "Superseded task plans cannot be reopened")
    if task_plan.status == status:
        return task_plan
    return TaskPlanRef(
        task_plan_id=task_plan.task_plan_id,
        project_id=task_plan.project_id,
        change_id=task_plan.change_id,
        specification_id=task_plan.specification_id,
        status=status,
        current_version=task_plan.current_version + 1,
    )


def ensure_task_plan_approved_for_ready(
    task_plan: TaskPlanRef | None,
) -> TaskPlanRef:
    if task_plan is None:
        raise DomainError(TASK_PLAN_NOT_FOUND, "Tasks require a valid task_plan_id")
    if task_plan.status not in {"approved", "active"}:
        raise DomainError(
            HUMAN_VALIDATION_REQUIRED,
            "Tasks can become ready only after task-plan approval",
        )
    return task_plan


def transition_task(
    task: TaskRef,
    status: TaskStatus,
    *,
    open_critical_findings: bool = False,
) -> TaskRef:
    if status == "ready":
        ensure_task_contract_complete(task)
    if status == "done" and open_critical_findings:
        raise DomainError(OPEN_CRITICAL_FINDINGS)
    if task.status == "done" and status != "done":
        raise DomainError(INVALID_STATE_TRANSITION, "Done tasks cannot be reopened")
    if task.status in {"rejected", "skipped"} and status != task.status:
        raise DomainError(INVALID_STATE_TRANSITION, "Rejected tasks cannot be reopened")
    if status == "pending_validation" and task.status != "in_progress":
        raise DomainError(INVALID_STATE_TRANSITION, "Only an implemented task can await validation")
    if status == "test_failed" and task.status != "pending_validation":
        raise DomainError(INVALID_STATE_TRANSITION, "Only a checked task can fail tests")
    if task.status == status:
        return task
    return TaskRef(
        task_id=task.task_id,
        project_id=task.project_id,
        change_id=task.change_id,
        status=status,
        input_artifacts=task.input_artifacts,
        expected_outputs=task.expected_outputs,
        acceptance_checks=task.acceptance_checks,
        traceability=task.traceability,
        current_version=task.current_version + 1,
    )


def transition_change_phase(
    phase: ChangePhaseRef,
    status: ChangePhaseStatus,
    *,
    output_artifacts: list[dict[str, object]] | None = None,
    blocking_reason: str | None = None,
) -> ChangePhaseRef:
    next_outputs = phase.output_artifacts if output_artifacts is None else output_artifacts
    ensure_phase_completion_outputs(status, next_outputs)
    if phase.status == "completed" and status != "completed":
        raise DomainError(INVALID_STATE_TRANSITION, "Completed phases cannot be reopened")
    if phase.status == status and next_outputs == phase.output_artifacts:
        return phase
    return ChangePhaseRef(
        phase=phase.phase,
        status=status,
        output_artifacts=next_outputs,
        blocking_reason=blocking_reason,
        current_version=phase.current_version + 1,
    )


def transition_change(change: ChangeRef, status: ChangeStatus) -> ChangeRef:
    if change.status == "archived" and status != "archived":
        raise DomainError(INVALID_STATE_TRANSITION, "Archived changes cannot be reopened")
    if change.status == status:
        return change
    return ChangeRef(
        change_id=change.change_id,
        project_id=change.project_id,
        status=status,
        current_version=change.current_version + 1,
    )


def ensure_same_project_relation(
    project_id: UUID,
    source_artifact: ArtifactRef,
    target_artifact: ArtifactRef,
) -> None:
    if source_artifact.project_id != project_id or target_artifact.project_id != project_id:
        raise DomainError(
            CROSS_PROJECT_RELATION_FORBIDDEN,
            "Relation artifacts must belong to the relation project",
        )


def ensure_phase_completion_outputs(
    status: ChangePhaseStatus,
    output_artifacts: list[dict[str, object]],
) -> None:
    if status == "completed" and not output_artifacts:
        raise DomainError(
            PHASE_OUTPUT_ARTIFACTS_REQUIRED,
            "Completed phases must declare output_artifacts",
        )


def ensure_task_plan_specification_approved(specification: SpecificationRef | None) -> None:
    if specification is None:
        raise DomainError(SPECIFICATION_NOT_FOUND, "Specification does not exist")
    if specification.status != "approved":
        raise DomainError(
            SPECIFICATION_NOT_APPROVED,
            "Task plans require an approved specification",
        )


def ensure_task_plan_matches_specification(
    task_plan: TaskPlanRef,
    specification: SpecificationRef,
) -> None:
    if (
        task_plan.specification_id != specification.specification_id
        or task_plan.project_id != specification.project_id
        or task_plan.change_id != specification.change_id
    ):
        raise DomainError(
            TASK_PLAN_SPECIFICATION_MISMATCH,
            "Task plan must reference the same project, change, and specification",
        )


def ensure_task_creation_prerequisites(
    task_plan: TaskPlanRef | None,
    specification: SpecificationRef | None,
) -> None:
    if task_plan is None:
        raise DomainError(TASK_PLAN_NOT_FOUND, "Tasks require a valid task_plan_id")

    ensure_task_plan_specification_approved(specification)
    ensure_task_plan_matches_specification(task_plan, specification)
    if task_plan.status not in {"approved", "active"}:
        raise DomainError(
            HUMAN_VALIDATION_REQUIRED,
            "Tasks require an approved task plan",
        )


def ensure_no_open_critical_findings(
    findings: list[FindingRef],
    *,
    project_id: UUID,
    change_id: UUID,
    task_id: UUID | None = None,
) -> None:
    blockers = [
        finding
        for finding in findings
        if finding.project_id == project_id
        and finding.change_id == change_id
        and (task_id is None or finding.task_id == task_id)
        and finding.severity == "critical"
        and finding.status == "open"
    ]
    if blockers:
        message = (
            "Tasks cannot be closed while critical findings are open"
            if task_id is not None
            else "Changes cannot be archived while critical findings are open"
        )
        raise DomainError(
            OPEN_CRITICAL_FINDINGS,
            message,
        )


def get_next_sdd_phase(
    phases: list[ChangePhaseRef],
    *,
    has_approved_specification: bool,
) -> NextSddPhase:
    phases_by_name = {phase.phase: phase for phase in phases}

    for phase_name in SDD_PHASE_SEQUENCE:
        phase = phases_by_name.get(phase_name)

        if phase is None:
            return _blocked_next_phase(
                phase_name,
                CHANGE_PHASE_NOT_FOUND,
                f"Phase {phase_name} is missing from the change flow",
            )

        if phase.status == "blocked":
            return _blocked_next_phase(
                phase.phase,
                CHANGE_PHASE_BLOCKED,
                phase.blocking_reason or f"Phase {phase.phase} is blocked",
            )

        if phase.phase == "tasks" and not has_approved_specification:
            return _blocked_next_phase(
                "tasks",
                SPECIFICATION_NOT_APPROVED,
                "Tasks phase requires at least one approved specification",
            )

        if phase.status == "completed":
            if not phase.output_artifacts:
                return _blocked_next_phase(
                    phase.phase,
                    PHASE_OUTPUT_ARTIFACTS_REQUIRED,
                    f"Completed phase {phase.phase} must declare output_artifacts",
                )
            continue

        return NextSddPhase(phase=phase.phase, executable=True)

    return NextSddPhase(
        phase=None,
        executable=False,
        blocking_code=SDD_FLOW_COMPLETE,
        message="All SDD phases are complete",
    )


def _blocked_next_phase(phase: SddPhase, blocking_code: str, message: str) -> NextSddPhase:
    return NextSddPhase(
        phase=phase,
        executable=False,
        blocking_code=blocking_code,
        message=message,
    )
