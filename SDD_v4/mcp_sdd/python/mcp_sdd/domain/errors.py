"""Central error catalog for stable MCP-SDD domain and API error codes."""

from dataclasses import dataclass
from types import MappingProxyType


@dataclass(frozen=True)
class ErrorDefinition:
    code: str
    default_message: str
    recommended_next_tool: str | None = None
    default_blockers: tuple[str, ...] = ()


PROJECT_NOT_FOUND = "PROJECT_NOT_FOUND"
PROJECT_NOT_ACTIVE = "PROJECT_NOT_ACTIVE"
CHANGE_NOT_FOUND = "CHANGE_NOT_FOUND"
REQUIREMENT_NOT_FOUND = "REQUIREMENT_NOT_FOUND"
SPECIFICATION_NOT_FOUND = "SPECIFICATION_NOT_FOUND"
SPECIFICATION_NOT_APPROVED = "SPECIFICATION_NOT_APPROVED"
TASK_PLAN_NOT_FOUND = "TASK_PLAN_NOT_FOUND"
TASK_CONTRACT_INCOMPLETE = "TASK_CONTRACT_INCOMPLETE"
OPEN_BLOCKING_QUESTIONS = "OPEN_BLOCKING_QUESTIONS"
OPEN_CRITICAL_FINDINGS = "OPEN_CRITICAL_FINDINGS"
CROSS_PROJECT_RELATION_FORBIDDEN = "CROSS_PROJECT_RELATION_FORBIDDEN"
VERSION_CONFLICT = "VERSION_CONFLICT"
IDEMPOTENCY_CONFLICT = "IDEMPOTENCY_CONFLICT"
EMBEDDING_STALE = "EMBEDDING_STALE"

PROJECT_AMBIGUOUS = "PROJECT_AMBIGUOUS"
PHASE_OUTPUT_ARTIFACTS_REQUIRED = "PHASE_OUTPUT_ARTIFACTS_REQUIRED"
TASK_PLAN_SPECIFICATION_MISMATCH = "TASK_PLAN_SPECIFICATION_MISMATCH"
CHANGE_PHASE_NOT_FOUND = "CHANGE_PHASE_NOT_FOUND"
CHANGE_PHASE_BLOCKED = "CHANGE_PHASE_BLOCKED"
SDD_FLOW_COMPLETE = "SDD_FLOW_COMPLETE"
INVALID_PROJECT_LOCATOR = "INVALID_PROJECT_LOCATOR"
INVALID_TOOL_INPUT = "INVALID_TOOL_INPUT"
ARBITRARY_SQL_NOT_ALLOWED = "ARBITRARY_SQL_NOT_ALLOWED"
SECRET_INPUT_NOT_ALLOWED = "SECRET_INPUT_NOT_ALLOWED"
TASK_NOT_FOUND = "TASK_NOT_FOUND"
INVALID_STATE_TRANSITION = "INVALID_STATE_TRANSITION"
HUMAN_VALIDATION_REQUIRED = "HUMAN_VALIDATION_REQUIRED"
VERIFY_CONTEXT_NOT_FOUND = "VERIFY_CONTEXT_NOT_FOUND"
EMBEDDING_STATUS_NOT_FOUND = "EMBEDDING_STATUS_NOT_FOUND"

DI04_ERROR_CODES = frozenset(
    {
        PROJECT_NOT_FOUND,
        PROJECT_NOT_ACTIVE,
        CHANGE_NOT_FOUND,
        REQUIREMENT_NOT_FOUND,
        SPECIFICATION_NOT_FOUND,
        SPECIFICATION_NOT_APPROVED,
        TASK_PLAN_NOT_FOUND,
        TASK_CONTRACT_INCOMPLETE,
        OPEN_BLOCKING_QUESTIONS,
        OPEN_CRITICAL_FINDINGS,
        CROSS_PROJECT_RELATION_FORBIDDEN,
        VERSION_CONFLICT,
        IDEMPOTENCY_CONFLICT,
        EMBEDDING_STALE,
        INVALID_STATE_TRANSITION,
        HUMAN_VALIDATION_REQUIRED,
    }
)

ERROR_CATALOG = MappingProxyType(
    {
        PROJECT_NOT_FOUND: ErrorDefinition(
            code=PROJECT_NOT_FOUND,
            default_message="Project does not exist or cannot be resolved.",
            recommended_next_tool="register_project",
        ),
        PROJECT_NOT_ACTIVE: ErrorDefinition(
            code=PROJECT_NOT_ACTIVE,
            default_message="Project is not active for writes.",
            recommended_next_tool="resolve_project",
        ),
        CHANGE_NOT_FOUND: ErrorDefinition(
            code=CHANGE_NOT_FOUND,
            default_message="Change does not exist in the project.",
            recommended_next_tool="create_change",
        ),
        REQUIREMENT_NOT_FOUND: ErrorDefinition(
            code=REQUIREMENT_NOT_FOUND,
            default_message="Specification references a requirement that does not exist.",
            recommended_next_tool="list_requirements",
        ),
        SPECIFICATION_NOT_FOUND: ErrorDefinition(
            code=SPECIFICATION_NOT_FOUND,
            default_message="Specification does not exist.",
            recommended_next_tool="get_spec_context",
        ),
        SPECIFICATION_NOT_APPROVED: ErrorDefinition(
            code=SPECIFICATION_NOT_APPROVED,
            default_message="Task planning requires an approved specification.",
            recommended_next_tool="get_spec_context",
        ),
        TASK_PLAN_NOT_FOUND: ErrorDefinition(
            code=TASK_PLAN_NOT_FOUND,
            default_message="Task requires a valid task plan.",
            recommended_next_tool="create_task_plan",
        ),
        TASK_CONTRACT_INCOMPLETE: ErrorDefinition(
            code=TASK_CONTRACT_INCOMPLETE,
            default_message="Task contract is missing required inputs, outputs, or checks.",
            recommended_next_tool="get_task_context",
            default_blockers=("input_artifacts", "expected_outputs", "acceptance_checks"),
        ),
        OPEN_BLOCKING_QUESTIONS: ErrorDefinition(
            code=OPEN_BLOCKING_QUESTIONS,
            default_message="Blocking open questions must be resolved before advancing.",
            recommended_next_tool="answer_open_question",
        ),
        OPEN_CRITICAL_FINDINGS: ErrorDefinition(
            code=OPEN_CRITICAL_FINDINGS,
            default_message="Critical findings must be resolved before closing the work.",
            recommended_next_tool="get_verification_context",
        ),
        CROSS_PROJECT_RELATION_FORBIDDEN: ErrorDefinition(
            code=CROSS_PROJECT_RELATION_FORBIDDEN,
            default_message="Relations between artifacts from different projects are forbidden.",
            recommended_next_tool="get_traceability",
        ),
        VERSION_CONFLICT: ErrorDefinition(
            code=VERSION_CONFLICT,
            default_message="expected_version does not match the current artifact version.",
            recommended_next_tool="get_artifact_history",
        ),
        IDEMPOTENCY_CONFLICT: ErrorDefinition(
            code=IDEMPOTENCY_CONFLICT,
            default_message="The same idempotency key was used with a different payload.",
            recommended_next_tool="get_change_context",
        ),
        EMBEDDING_STALE: ErrorDefinition(
            code=EMBEDDING_STALE,
            default_message="A stale embedding cannot be used as current knowledge.",
            recommended_next_tool="get_embedding_status",
        ),
        PROJECT_AMBIGUOUS: ErrorDefinition(
            code=PROJECT_AMBIGUOUS,
            default_message="Project locator resolved more than one project.",
            recommended_next_tool="resolve_project",
        ),
        PHASE_OUTPUT_ARTIFACTS_REQUIRED: ErrorDefinition(
            code=PHASE_OUTPUT_ARTIFACTS_REQUIRED,
            default_message="Completed phases must declare output_artifacts.",
            recommended_next_tool="get_next_sdd_phase",
        ),
        TASK_PLAN_SPECIFICATION_MISMATCH: ErrorDefinition(
            code=TASK_PLAN_SPECIFICATION_MISMATCH,
            default_message=(
                "Task plan and specification must belong to the same project and change."
            ),
            recommended_next_tool="get_task_context",
        ),
        CHANGE_PHASE_NOT_FOUND: ErrorDefinition(
            code=CHANGE_PHASE_NOT_FOUND,
            default_message="A required change phase is missing from the flow.",
            recommended_next_tool="get_next_sdd_phase",
        ),
        CHANGE_PHASE_BLOCKED: ErrorDefinition(
            code=CHANGE_PHASE_BLOCKED,
            default_message="The current change phase is blocked.",
            recommended_next_tool="get_next_sdd_phase",
        ),
        SDD_FLOW_COMPLETE: ErrorDefinition(
            code=SDD_FLOW_COMPLETE,
            default_message="All SDD phases are complete.",
            recommended_next_tool=None,
        ),
        INVALID_PROJECT_LOCATOR: ErrorDefinition(
            code=INVALID_PROJECT_LOCATOR,
            default_message="Project locator input is invalid.",
            recommended_next_tool="resolve_project",
        ),
        INVALID_TOOL_INPUT: ErrorDefinition(
            code=INVALID_TOOL_INPUT,
            default_message="Tool input is invalid.",
            recommended_next_tool=None,
        ),
        ARBITRARY_SQL_NOT_ALLOWED: ErrorDefinition(
            code=ARBITRARY_SQL_NOT_ALLOWED,
            default_message="MCP-SDD V1 contracts do not accept arbitrary SQL input.",
            recommended_next_tool="get_change_context",
        ),
        SECRET_INPUT_NOT_ALLOWED: ErrorDefinition(
            code=SECRET_INPUT_NOT_ALLOWED,
            default_message="Secrets must not be sent in MCP-SDD tool payloads.",
            recommended_next_tool="upsert_embedding_model_config",
        ),
        TASK_NOT_FOUND: ErrorDefinition(
            code=TASK_NOT_FOUND,
            default_message="Task does not exist.",
            recommended_next_tool="get_task_context",
        ),
        INVALID_STATE_TRANSITION: ErrorDefinition(
            code=INVALID_STATE_TRANSITION,
            default_message="The requested state transition is not allowed.",
            recommended_next_tool="get_task_context",
        ),
        HUMAN_VALIDATION_REQUIRED: ErrorDefinition(
            code=HUMAN_VALIDATION_REQUIRED,
            default_message="Human validation is required before approval.",
            recommended_next_tool="get_spec_context",
        ),
        VERIFY_CONTEXT_NOT_FOUND: ErrorDefinition(
            code=VERIFY_CONTEXT_NOT_FOUND,
            default_message="Verification context does not exist.",
            recommended_next_tool="get_verification_context",
        ),
        EMBEDDING_STATUS_NOT_FOUND: ErrorDefinition(
            code=EMBEDDING_STATUS_NOT_FOUND,
            default_message="Embedding status does not exist.",
            recommended_next_tool="get_embedding_status",
        ),
    }
)


def get_error_definition(error_code: str) -> ErrorDefinition | None:
    return ERROR_CATALOG.get(error_code)
