"""Domain-facing explore, propose, and spec API tool contracts and callables."""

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
from mcp_sdd.domain.core import DomainError

SPEC_PHASE_TOOLS: tuple[ToolDescriptor, ...] = (
    ToolDescriptor(
        name="record_exploration_note",
        description="Record a project/change-scoped exploration note.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "note",
            "tags",
            "idempotency_key",
        ),
    ),
    ToolDescriptor(
        name="create_open_question",
        description="Create an open product or domain question for a change.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "question",
            "is_blocking",
            "idempotency_key",
        ),
    ),
    ToolDescriptor(
        name="answer_open_question",
        description="Answer an existing open question without exposing storage details.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "open_question_id",
            "answer",
            "idempotency_key",
            "expected_version",
        ),
    ),
    ToolDescriptor(
        name="create_change_proposal",
        description="Create a structured change proposal for the propose phase.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "title",
            "objective",
            "scope_items",
            "non_goals",
            "idempotency_key",
            "expected_version",
        ),
    ),
    ToolDescriptor(
        name="update_change_proposal",
        description="Update proposal content with version conflict protection.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "change_proposal_id",
            "title",
            "objective",
            "scope_items",
            "non_goals",
            "idempotency_key",
            "expected_version",
        ),
    ),
    ToolDescriptor(
        name="get_change_proposal",
        description="Return the current minimal proposal package for a change.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
        ),
    ),
    ToolDescriptor(
        name="create_requirement",
        description="Create a project/change-scoped requirement.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "requirement_key",
            "title",
            "description",
            "idempotency_key",
            "expected_version",
        ),
    ),
    ToolDescriptor(
        name="update_requirement",
        description="Update a requirement with version conflict protection.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "requirement_id",
            "requirement_key",
            "title",
            "description",
            "idempotency_key",
            "expected_version",
        ),
    ),
    ToolDescriptor(
        name="get_requirement",
        description="Return one current requirement.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "requirement_id",
        ),
    ),
    ToolDescriptor(
        name="delete_requirement",
        description="Delete a requirement; the current host approval becomes stale.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "requirement_id",
            "idempotency_key",
            "expected_version",
        ),
    ),
    ToolDescriptor(
        name="list_requirements",
        description="Return minimal requirements for one change.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
        ),
    ),
    ToolDescriptor(
        name="create_specification",
        description="Create a specification linked to valid requirements.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "spec_key",
            "title",
            "requirement_ids",
            "status",
            "text_markdown",
            "metadata_json",
            "idempotency_key",
            "expected_version",
        ),
    ),
    ToolDescriptor(
        name="update_specification",
        description="Update a specification with requirement traceability.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "specification_id",
            "spec_key",
            "title",
            "requirement_ids",
            "status",
            "text_markdown",
            "metadata_json",
            "idempotency_key",
            "expected_version",
        ),
    ),
    ToolDescriptor(
        name="get_specification",
        description="Return one current specification with requirement traceability.",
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
        name="delete_specification",
        description="Delete a specification that has no dependent task plans or tasks.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "specification_id",
            "idempotency_key",
            "expected_version",
        ),
    ),
    ToolDescriptor(
        name="list_specifications",
        description="List specifications linked to one requirement within a change.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "requirement_id",
        ),
    ),
    ToolDescriptor(
        name="create_acceptance_scenario",
        description="Create an acceptance scenario for a specification.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "specification_id",
            "title",
            "given",
            "when",
            "then",
            "position",
            "idempotency_key",
        ),
    ),
    ToolDescriptor(
        name="create_business_rule",
        description="Create a business rule for a specification.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "specification_id",
            "rule_key",
            "statement",
            "idempotency_key",
        ),
    ),
    ToolDescriptor(
        name="get_spec_context",
        description="Return spec context. Use compact=true for approval and optional specification_id for its execution contract.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "compact",
            "specification_id",
        ),
    ),
)


@dataclass(frozen=True)
class ChangeScopedInput:
    """Base input for change-scoped explore/propose/spec tools."""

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
class RecordExplorationNoteInput:
    project_locator: ProjectLocator
    change_id: UUID
    note: str
    tags: tuple[str, ...] = ()
    idempotency_key: str | None = None

    @classmethod
    def from_mapping(cls, payload: Mapping[str, object]) -> "RecordExplorationNoteInput":
        reject_arbitrary_sql_fields(payload)
        return cls(
            project_locator=ProjectLocator.from_mapping(payload),
            change_id=_required_uuid(payload, "change_id"),
            note=_required_text(payload, "note"),
            tags=_optional_text_tuple(payload.get("tags"), "tags"),
            idempotency_key=_optional_text(payload.get("idempotency_key")),
        )


@dataclass(frozen=True)
class CreateOpenQuestionInput:
    project_locator: ProjectLocator
    change_id: UUID
    question: str
    is_blocking: bool = False
    idempotency_key: str | None = None

    @classmethod
    def from_mapping(cls, payload: Mapping[str, object]) -> "CreateOpenQuestionInput":
        reject_arbitrary_sql_fields(payload)
        return cls(
            project_locator=ProjectLocator.from_mapping(payload),
            change_id=_required_uuid(payload, "change_id"),
            question=_required_text(payload, "question"),
            is_blocking=_optional_bool(payload.get("is_blocking"), "is_blocking", default=False),
            idempotency_key=_optional_text(payload.get("idempotency_key")),
        )


@dataclass(frozen=True)
class AnswerOpenQuestionInput:
    project_locator: ProjectLocator
    change_id: UUID
    open_question_id: UUID
    answer: str
    idempotency_key: str | None = None
    expected_version: int | None = None

    @classmethod
    def from_mapping(cls, payload: Mapping[str, object]) -> "AnswerOpenQuestionInput":
        reject_arbitrary_sql_fields(payload)
        return cls(
            project_locator=ProjectLocator.from_mapping(payload),
            change_id=_required_uuid(payload, "change_id"),
            open_question_id=_required_uuid(payload, "open_question_id"),
            answer=_required_text(payload, "answer"),
            idempotency_key=_optional_text(payload.get("idempotency_key")),
            expected_version=_optional_int(payload.get("expected_version"), "expected_version"),
        )


@dataclass(frozen=True)
class ChangeProposalInput:
    project_locator: ProjectLocator
    change_id: UUID
    title: str
    objective: str
    scope_items: tuple[str, ...] = ()
    non_goals: tuple[str, ...] = ()
    idempotency_key: str | None = None
    expected_version: int | None = None
    change_proposal_id: UUID | None = None

    @classmethod
    def create_from_mapping(cls, payload: Mapping[str, object]) -> "ChangeProposalInput":
        reject_arbitrary_sql_fields(payload)
        return cls(
            project_locator=ProjectLocator.from_mapping(payload),
            change_id=_required_uuid(payload, "change_id"),
            title=_required_text(payload, "title"),
            objective=_required_text(payload, "objective"),
            scope_items=_optional_text_tuple(payload.get("scope_items"), "scope_items"),
            non_goals=_optional_text_tuple(payload.get("non_goals"), "non_goals"),
            idempotency_key=_optional_text(payload.get("idempotency_key")),
            expected_version=_optional_int(payload.get("expected_version"), "expected_version"),
        )

    @classmethod
    def update_from_mapping(cls, payload: Mapping[str, object]) -> "ChangeProposalInput":
        request = cls.create_from_mapping(payload)
        return cls(
            **{
                **request.__dict__,
                "change_proposal_id": _required_uuid(payload, "change_proposal_id"),
            }
        )


@dataclass(frozen=True)
class RequirementInput:
    project_locator: ProjectLocator
    change_id: UUID
    requirement_key: str | None
    title: str | None
    description: str | None
    idempotency_key: str | None = None
    expected_version: int | None = None
    requirement_id: UUID | None = None

    @classmethod
    def create_from_mapping(cls, payload: Mapping[str, object]) -> "RequirementInput":
        reject_arbitrary_sql_fields(payload)
        return cls(
            project_locator=ProjectLocator.from_mapping(payload),
            change_id=_required_uuid(payload, "change_id"),
            requirement_key=_required_text(payload, "requirement_key"),
            title=_required_text(payload, "title"),
            description=_required_text(payload, "description"),
            idempotency_key=_optional_text(payload.get("idempotency_key")),
            expected_version=_optional_int(payload.get("expected_version"), "expected_version"),
        )

    @classmethod
    def update_from_mapping(cls, payload: Mapping[str, object]) -> "RequirementInput":
        reject_arbitrary_sql_fields(payload)
        if not any(field in payload for field in ("requirement_key", "title", "description")):
            raise ContractError(
                "INVALID_TOOL_INPUT", "At least one requirement field must be updated"
            )
        return cls(
            project_locator=ProjectLocator.from_mapping(payload),
            change_id=_required_uuid(payload, "change_id"),
            requirement_key=(
                _required_text(payload, "requirement_key")
                if "requirement_key" in payload else None
            ),
            title=_required_text(payload, "title") if "title" in payload else None,
            description=(
                _required_text(payload, "description") if "description" in payload else None
            ),
            idempotency_key=_optional_text(payload.get("idempotency_key")),
            expected_version=_required_int(payload, "expected_version"),
            requirement_id=_required_uuid(payload, "requirement_id"),
        )


@dataclass(frozen=True)
class RequirementLookupInput(ChangeScopedInput):
    requirement_id: UUID

    @classmethod
    def from_mapping(cls, payload: Mapping[str, object]) -> "RequirementLookupInput":
        base = ChangeScopedInput.from_mapping(payload)
        return cls(
            project_locator=base.project_locator,
            change_id=base.change_id,
            requirement_id=_required_uuid(payload, "requirement_id"),
        )


@dataclass(frozen=True)
class SpecificationInput:
    project_locator: ProjectLocator
    change_id: UUID
    spec_key: str | None
    title: str | None
    requirement_ids: tuple[UUID, ...] | None
    status: str | None = "draft"
    text_markdown: str | None = ""
    metadata_json: Mapping[str, object] | None = None
    idempotency_key: str | None = None
    expected_version: int | None = None
    specification_id: UUID | None = None

    @classmethod
    def create_from_mapping(cls, payload: Mapping[str, object]) -> "SpecificationInput":
        reject_arbitrary_sql_fields(payload)
        return cls(
            project_locator=ProjectLocator.from_mapping(payload),
            change_id=_required_uuid(payload, "change_id"),
            spec_key=_required_text(payload, "spec_key"),
            title=_required_text(payload, "title"),
            requirement_ids=_required_uuid_tuple(payload.get("requirement_ids"), "requirement_ids"),
            status=_optional_status(payload.get("status")),
            text_markdown=_markdown_text(payload.get("text_markdown", "")),
            metadata_json=_optional_mapping(payload.get("metadata_json"), "metadata_json"),
            idempotency_key=_optional_text(payload.get("idempotency_key")),
            expected_version=_optional_int(payload.get("expected_version"), "expected_version"),
        )

    @classmethod
    def update_from_mapping(cls, payload: Mapping[str, object]) -> "SpecificationInput":
        reject_arbitrary_sql_fields(payload)
        if not any(field in payload for field in (
            "spec_key", "title", "requirement_ids", "status", "text_markdown", "metadata_json"
        )):
            raise ContractError(
                "INVALID_TOOL_INPUT", "At least one specification field must be updated"
            )
        return cls(
            project_locator=ProjectLocator.from_mapping(payload),
            change_id=_required_uuid(payload, "change_id"),
            spec_key=_required_text(payload, "spec_key") if "spec_key" in payload else None,
            title=_required_text(payload, "title") if "title" in payload else None,
            requirement_ids=(
                _required_uuid_tuple(payload.get("requirement_ids"), "requirement_ids")
                if "requirement_ids" in payload else None
            ),
            status=_optional_status(payload.get("status")) if "status" in payload else None,
            text_markdown=(
                _markdown_text(payload["text_markdown"]) if "text_markdown" in payload else None
            ),
            metadata_json=_optional_mapping(payload.get("metadata_json"), "metadata_json"),
            idempotency_key=_optional_text(payload.get("idempotency_key")),
            expected_version=_required_int(payload, "expected_version"),
            specification_id=_required_uuid(payload, "specification_id"),
        )


@dataclass(frozen=True)
class SpecificationLookupInput(ChangeScopedInput):
    specification_id: UUID

    @classmethod
    def from_mapping(cls, payload: Mapping[str, object]) -> "SpecificationLookupInput":
        base = ChangeScopedInput.from_mapping(payload)
        return cls(
            project_locator=base.project_locator,
            change_id=base.change_id,
            specification_id=_required_uuid(payload, "specification_id"),
        )


@dataclass(frozen=True)
class ArtifactDeleteInput(ChangeScopedInput):
    artifact_id: UUID
    expected_version: int | None = None
    idempotency_key: str | None = None

    @classmethod
    def from_mapping(cls, payload: Mapping[str, object], *, field_name: str):
        reject_arbitrary_sql_fields(payload)
        base = ChangeScopedInput.from_mapping(payload)
        return cls(
            project_locator=base.project_locator,
            change_id=base.change_id,
            artifact_id=_required_uuid(payload, field_name),
            expected_version=_required_int(payload, "expected_version"),
            idempotency_key=_optional_text(payload.get("idempotency_key")),
        )


@dataclass(frozen=True)
class CreateAcceptanceScenarioInput:
    project_locator: ProjectLocator
    change_id: UUID
    specification_id: UUID
    title: str
    given: str
    when: str
    then: str
    position: int = 0
    idempotency_key: str | None = None

    @classmethod
    def from_mapping(cls, payload: Mapping[str, object]) -> "CreateAcceptanceScenarioInput":
        reject_arbitrary_sql_fields(payload)
        return cls(
            project_locator=ProjectLocator.from_mapping(payload),
            change_id=_required_uuid(payload, "change_id"),
            specification_id=_required_uuid(payload, "specification_id"),
            title=_required_text(payload, "title"),
            given=_required_text(payload, "given"),
            when=_required_text(payload, "when"),
            then=_required_text(payload, "then"),
            position=_optional_int(payload.get("position"), "position") or 0,
            idempotency_key=_optional_text(payload.get("idempotency_key")),
        )


@dataclass(frozen=True)
class CreateBusinessRuleInput:
    project_locator: ProjectLocator
    change_id: UUID
    specification_id: UUID
    rule_key: str
    statement: str
    idempotency_key: str | None = None

    @classmethod
    def from_mapping(cls, payload: Mapping[str, object]) -> "CreateBusinessRuleInput":
        reject_arbitrary_sql_fields(payload)
        return cls(
            project_locator=ProjectLocator.from_mapping(payload),
            change_id=_required_uuid(payload, "change_id"),
            specification_id=_required_uuid(payload, "specification_id"),
            rule_key=_required_text(payload, "rule_key"),
            statement=_required_text(payload, "statement"),
            idempotency_key=_optional_text(payload.get("idempotency_key")),
        )


@dataclass(frozen=True)
class SpecArtifactSummary:
    """Canonical spec-phase artifact returned by repositories."""

    artifact_id: UUID
    artifact_type: str
    current_version: int
    summary: Mapping[str, object]


@dataclass(frozen=True)
class SpecContext:
    """Minimal spec-phase context for downstream phases."""

    proposal: Mapping[str, object] | None
    requirements: tuple[Mapping[str, object], ...]
    specifications: tuple[Mapping[str, object], ...]
    business_rules: tuple[Mapping[str, object], ...]
    acceptance_scenarios: tuple[Mapping[str, object], ...]
    open_questions: tuple[Mapping[str, object], ...] = ()
    requirements_approved: bool = False
    requirements_approval: Mapping[str, object] | None = None


class SpecToolRepository(Protocol):
    """Persistence boundary required by explore/propose/spec callables."""

    def find_projects(
        self,
        *,
        project_id: UUID | None = None,
        project_name: str | None = None,
        local_path: str | None = None,
        gitlab_repository_url: str | None = None,
    ) -> Sequence[ProjectResolutionCandidate]: ...

    def record_exploration_note(
        self,
        project_id: UUID,
        request: RecordExplorationNoteInput,
    ) -> SpecArtifactSummary: ...

    def create_open_question(
        self,
        project_id: UUID,
        request: CreateOpenQuestionInput,
    ) -> SpecArtifactSummary: ...

    def answer_open_question(
        self,
        project_id: UUID,
        request: AnswerOpenQuestionInput,
    ) -> SpecArtifactSummary: ...

    def create_change_proposal(
        self,
        project_id: UUID,
        request: ChangeProposalInput,
    ) -> SpecArtifactSummary: ...

    def update_change_proposal(
        self,
        project_id: UUID,
        request: ChangeProposalInput,
    ) -> SpecArtifactSummary: ...

    def get_change_proposal(self, project_id: UUID, change_id: UUID) -> SpecArtifactSummary: ...

    def create_requirement(
        self,
        project_id: UUID,
        request: RequirementInput,
    ) -> SpecArtifactSummary: ...

    def update_requirement(
        self,
        project_id: UUID,
        request: RequirementInput,
    ) -> SpecArtifactSummary: ...

    def get_requirement(
        self,
        project_id: UUID,
        change_id: UUID,
        requirement_id: UUID,
    ) -> SpecArtifactSummary: ...

    def delete_requirement(
        self, project_id: UUID, request: "ArtifactDeleteInput"
    ) -> SpecArtifactSummary: ...

    def list_requirements(
        self,
        project_id: UUID,
        change_id: UUID,
    ) -> Sequence[SpecArtifactSummary]: ...

    def create_specification(
        self,
        project_id: UUID,
        request: SpecificationInput,
    ) -> SpecArtifactSummary: ...

    def update_specification(
        self,
        project_id: UUID,
        request: SpecificationInput,
    ) -> SpecArtifactSummary: ...

    def get_specification(
        self,
        project_id: UUID,
        change_id: UUID,
        specification_id: UUID,
    ) -> SpecArtifactSummary: ...

    def delete_specification(
        self, project_id: UUID, request: "ArtifactDeleteInput"
    ) -> SpecArtifactSummary: ...

    def list_specifications(
        self,
        project_id: UUID,
        change_id: UUID,
        requirement_id: UUID,
    ) -> Sequence[SpecArtifactSummary]: ...

    def create_acceptance_scenario(
        self,
        project_id: UUID,
        request: CreateAcceptanceScenarioInput,
    ) -> SpecArtifactSummary: ...

    def create_business_rule(
        self,
        project_id: UUID,
        request: CreateBusinessRuleInput,
    ) -> SpecArtifactSummary: ...

    def get_spec_context(self, project_id: UUID, change_id: UUID) -> SpecContext: ...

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


def record_exploration_note(
    payload: Mapping[str, object],
    *,
    repository: SpecToolRepository,
) -> ResponseEnvelope:
    try:
        request = RecordExplorationNoteInput.from_mapping(payload)
    except DomainError as error:
        return ResponseEnvelope.from_error(error)
    return _write_response(
        payload,
        request,
        repository,
        lambda project_id: repository.record_exploration_note(project_id, request),
        tool_name="record_exploration_note",
        message="Exploration note recorded",
    )


def create_open_question(
    payload: Mapping[str, object],
    *,
    repository: SpecToolRepository,
) -> ResponseEnvelope:
    try:
        request = CreateOpenQuestionInput.from_mapping(payload)
    except DomainError as error:
        return ResponseEnvelope.from_error(error)
    return _write_response(
        payload,
        request,
        repository,
        lambda project_id: repository.create_open_question(project_id, request),
        tool_name="create_open_question",
        message="Open question created",
    )


def answer_open_question(
    payload: Mapping[str, object],
    *,
    repository: SpecToolRepository,
) -> ResponseEnvelope:
    try:
        request = AnswerOpenQuestionInput.from_mapping(payload)
    except DomainError as error:
        return ResponseEnvelope.from_error(error)
    return _write_response(
        payload,
        request,
        repository,
        lambda project_id: repository.answer_open_question(project_id, request),
        tool_name="answer_open_question",
        message="Open question answered",
    )


def create_change_proposal(
    payload: Mapping[str, object],
    *,
    repository: SpecToolRepository,
) -> ResponseEnvelope:
    try:
        request = ChangeProposalInput.create_from_mapping(payload)
    except DomainError as error:
        return ResponseEnvelope.from_error(error)
    return _write_response(
        payload,
        request,
        repository,
        lambda project_id: repository.create_change_proposal(project_id, request),
        tool_name="create_change_proposal",
        message="Change proposal created",
    )


def update_change_proposal(
    payload: Mapping[str, object],
    *,
    repository: SpecToolRepository,
) -> ResponseEnvelope:
    try:
        request = ChangeProposalInput.update_from_mapping(payload)
    except DomainError as error:
        return ResponseEnvelope.from_error(error)
    return _write_response(
        payload,
        request,
        repository,
        lambda project_id: repository.update_change_proposal(project_id, request),
        tool_name="update_change_proposal",
        message="Change proposal updated",
    )


def get_change_proposal(
    payload: Mapping[str, object],
    *,
    repository: SpecToolRepository,
) -> ResponseEnvelope:
    try:
        request = ChangeScopedInput.from_mapping(payload)
    except DomainError as error:
        return ResponseEnvelope.from_error(error)
    return _read_artifact_response(
        request,
        repository,
        lambda project_id: repository.get_change_proposal(project_id, request.change_id),
        message="Change proposal resolved",
    )


def create_requirement(
    payload: Mapping[str, object],
    *,
    repository: SpecToolRepository,
) -> ResponseEnvelope:
    try:
        request = RequirementInput.create_from_mapping(payload)
    except DomainError as error:
        return ResponseEnvelope.from_error(error)
    return _write_response(
        payload,
        request,
        repository,
        lambda project_id: repository.create_requirement(project_id, request),
        tool_name="create_requirement",
        message="Requirement created",
    )


def update_requirement(
    payload: Mapping[str, object],
    *,
    repository: SpecToolRepository,
) -> ResponseEnvelope:
    try:
        request = RequirementInput.update_from_mapping(payload)
    except DomainError as error:
        return ResponseEnvelope.from_error(error)
    return _write_response(
        payload,
        request,
        repository,
        lambda project_id: repository.update_requirement(project_id, request),
        tool_name="update_requirement",
        message="Requirement updated",
    )


def get_requirement(
    payload: Mapping[str, object],
    *,
    repository: SpecToolRepository,
) -> ResponseEnvelope:
    try:
        request = RequirementLookupInput.from_mapping(payload)
    except DomainError as error:
        return ResponseEnvelope.from_error(error)
    return _read_artifact_response(
        request,
        repository,
        lambda project_id: repository.get_requirement(
            project_id,
            request.change_id,
            request.requirement_id,
        ),
        message="Requirement resolved",
    )


def delete_requirement(
    payload: Mapping[str, object], *, repository: SpecToolRepository
) -> ResponseEnvelope:
    return _delete_spec_artifact(
        payload,
        repository=repository,
        tool_name="delete_requirement",
        field_name="requirement_id",
        method="delete_requirement",
        message="Requirement deleted",
    )


def list_requirements(
    payload: Mapping[str, object],
    *,
    repository: SpecToolRepository,
) -> ResponseEnvelope:
    project_id: UUID | None = None
    change_id: UUID | None = None
    try:
        request = ChangeScopedInput.from_mapping(payload)
        change_id = request.change_id
        project_id = _resolve_project(request.project_locator, repository).project_id
        requirements = tuple(repository.list_requirements(project_id, request.change_id))
    except DomainError as error:
        return ResponseEnvelope.from_error(error, project_id=project_id, change_id=change_id)

    return ResponseEnvelope.success(
        project_id=project_id,
        change_id=change_id,
        artifacts=tuple(_artifact_reference(requirement) for requirement in requirements),
        message="Requirements listed",
        metadata={"requirements": tuple(requirement.summary for requirement in requirements)},
    )


def create_specification(
    payload: Mapping[str, object],
    *,
    repository: SpecToolRepository,
) -> ResponseEnvelope:
    try:
        request = SpecificationInput.create_from_mapping(payload)
    except DomainError as error:
        return ResponseEnvelope.from_error(error)
    return _write_response(
        payload,
        request,
        repository,
        lambda project_id: repository.create_specification(project_id, request),
        tool_name="create_specification",
        message="Specification created",
        relations=tuple(
            f"requirement:{requirement_id}->specification"
            for requirement_id in (request.requirement_ids or ())
        ),
    )


def update_specification(
    payload: Mapping[str, object],
    *,
    repository: SpecToolRepository,
) -> ResponseEnvelope:
    try:
        request = SpecificationInput.update_from_mapping(payload)
    except DomainError as error:
        return ResponseEnvelope.from_error(error)
    return _write_response(
        payload,
        request,
        repository,
        lambda project_id: repository.update_specification(project_id, request),
        tool_name="update_specification",
        message="Specification updated",
        relations=tuple(
            f"requirement:{requirement_id}->specification:{request.specification_id}"
            for requirement_id in (request.requirement_ids or ())
        ),
    )


def get_specification(
    payload: Mapping[str, object],
    *,
    repository: SpecToolRepository,
) -> ResponseEnvelope:
    try:
        request = SpecificationLookupInput.from_mapping(payload)
    except DomainError as error:
        return ResponseEnvelope.from_error(error)
    return _read_artifact_response(
        request,
        repository,
        lambda project_id: repository.get_specification(
            project_id,
            request.change_id,
            request.specification_id,
        ),
        message="Specification resolved",
    )


def delete_specification(
    payload: Mapping[str, object], *, repository: SpecToolRepository
) -> ResponseEnvelope:
    return _delete_spec_artifact(
        payload,
        repository=repository,
        tool_name="delete_specification",
        field_name="specification_id",
        method="delete_specification",
        message="Specification deleted",
    )


def list_specifications(
    payload: Mapping[str, object],
    *,
    repository: SpecToolRepository,
) -> ResponseEnvelope:
    project_id: UUID | None = None
    change_id: UUID | None = None
    try:
        request = RequirementLookupInput.from_mapping(payload)
        change_id = request.change_id
        project_id = _resolve_project(request.project_locator, repository).project_id
        specifications = tuple(
            repository.list_specifications(project_id, change_id, request.requirement_id)
        )
    except DomainError as error:
        return ResponseEnvelope.from_error(error, project_id=project_id, change_id=change_id)

    return ResponseEnvelope.success(
        project_id=project_id,
        change_id=change_id,
        artifacts=tuple(_artifact_reference(item) for item in specifications),
        message="Specifications listed",
        metadata={"specifications": tuple(item.summary for item in specifications)},
    )


def create_acceptance_scenario(
    payload: Mapping[str, object],
    *,
    repository: SpecToolRepository,
) -> ResponseEnvelope:
    try:
        request = CreateAcceptanceScenarioInput.from_mapping(payload)
    except DomainError as error:
        return ResponseEnvelope.from_error(error)
    return _write_response(
        payload,
        request,
        repository,
        lambda project_id: repository.create_acceptance_scenario(project_id, request),
        tool_name="create_acceptance_scenario",
        message="Acceptance scenario created",
        relations=(f"specification:{request.specification_id}->acceptance_scenario",),
    )


def create_business_rule(
    payload: Mapping[str, object],
    *,
    repository: SpecToolRepository,
) -> ResponseEnvelope:
    try:
        request = CreateBusinessRuleInput.from_mapping(payload)
    except DomainError as error:
        return ResponseEnvelope.from_error(error)
    return _write_response(
        payload,
        request,
        repository,
        lambda project_id: repository.create_business_rule(project_id, request),
        tool_name="create_business_rule",
        message="Business rule created",
        relations=(f"specification:{request.specification_id}->business_rule",),
    )


def get_spec_context(
    payload: Mapping[str, object],
    *,
    repository: SpecToolRepository,
) -> ResponseEnvelope:
    project_id: UUID | None = None
    change_id: UUID | None = None
    try:
        request = ChangeScopedInput.from_mapping(payload)
        change_id = request.change_id
        project_id = _resolve_project(request.project_locator, repository).project_id
        compact = _optional_bool(payload.get("compact"), "compact", default=False)
        selected = (
            _required_uuid(payload, "specification_id")
            if compact and payload.get("specification_id") is not None
            else None
        )
        context = repository.get_spec_context(project_id, request.change_id)
    except DomainError as error:
        return ResponseEnvelope.from_error(error, project_id=project_id, change_id=change_id)

    if compact:
        # Keep long proposal, requirement and specification bodies out of SDK tool output.
        summaries = []
        for spec in context.specifications:
            if selected is not None and str(spec["specification_id"]) != str(selected):
                continue
            metadata = spec.get("metadata_json") or {}
            summaries.append({
                "specification_id": spec["specification_id"],
                "current_version": spec["current_version"],
                "status": spec["status"],
                "metadata_json": {
                    "execution_contract": metadata.get("execution_contract", {}),
                },
            })
        return ResponseEnvelope.success(
            project_id=project_id,
            change_id=change_id,
            message="Compact specification context resolved",
            metadata={
                "requirements_approved": context.requirements_approved,
                "requirements_approval": context.requirements_approval,
                "specifications": tuple(summaries),
            },
        )

    return ResponseEnvelope.success(
        project_id=project_id,
        change_id=change_id,
        message="Spec context resolved",
        metadata={
            "proposal": context.proposal,
            "requirements": context.requirements,
            "specifications": context.specifications,
            "business_rules": context.business_rules,
            "acceptance_scenarios": context.acceptance_scenarios,
            "open_questions": context.open_questions,
            "requirements_approved": context.requirements_approved,
            "requirements_approval": context.requirements_approval,
        },
    )


def _delete_spec_artifact(
    payload: Mapping[str, object],
    *,
    repository: SpecToolRepository,
    tool_name: str,
    field_name: str,
    method: str,
    message: str,
) -> ResponseEnvelope:
    try:
        request = ArtifactDeleteInput.from_mapping(payload, field_name=field_name)
    except DomainError as error:
        return ResponseEnvelope.from_error(error)
    return _write_response(
        payload,
        request,
        repository,
        lambda project_id: getattr(repository, method)(project_id, request),
        tool_name=tool_name,
        message=message,
    )


def _write_response(
    payload: Mapping[str, object],
    request: object,
    repository: SpecToolRepository,
    operation: Callable[[UUID], SpecArtifactSummary],
    *,
    tool_name: str,
    message: str,
    relations: Sequence[str] = (),
) -> ResponseEnvelope:
    project_id: UUID | None = None
    change_id = getattr(request, "change_id", None)
    try:
        project_id = _resolve_write_project(request.project_locator, repository).project_id
        idempotency_key = require_idempotency_key(getattr(request, "idempotency_key", None))

        def execute() -> ResponseEnvelope:
            artifact = operation(project_id)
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
    repository: SpecToolRepository,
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


def _read_artifact_response(
    request: ChangeScopedInput,
    repository: SpecToolRepository,
    operation: object,
    *,
    message: str,
) -> ResponseEnvelope:
    project_id: UUID | None = None
    try:
        project_id = _resolve_project(request.project_locator, repository).project_id
        artifact = operation(project_id)
    except DomainError as error:
        return ResponseEnvelope.from_error(
            error,
            project_id=project_id,
            change_id=request.change_id,
        )

    return ResponseEnvelope.success(
        project_id=project_id,
        change_id=request.change_id,
        artifacts=(_artifact_reference(artifact),),
        current_version=artifact.current_version,
        message=message,
        metadata=artifact.summary,
    )


def _artifact_reference(artifact: SpecArtifactSummary) -> ArtifactReference:
    return ArtifactReference(
        artifact_id=artifact.artifact_id,
        artifact_type=artifact.artifact_type,
        current_version=artifact.current_version,
    )


def _resolve_project(
    locator: ProjectLocator,
    repository: SpecToolRepository,
) -> ProjectResolutionCandidate:
    return resolve_project_contract(
        locator,
        repository.find_projects(**locator.locator_values),
    )


def _resolve_write_project(
    locator: ProjectLocator,
    repository: SpecToolRepository,
) -> ProjectResolutionCandidate:
    return resolve_write_project_contract(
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
            recommended_next_tool="get_spec_context",
        )
    return value


def _required_int(payload: Mapping[str, object], field_name: str) -> int:
    value = payload.get(field_name)
    if isinstance(value, bool) or not isinstance(value, int):
        raise ContractError(
            "INVALID_TOOL_INPUT",
            f"{field_name} is required and must be an integer",
            blockers=(field_name,),
        )
    return value


def _markdown_text(value: object) -> str:
    if not isinstance(value, str):
        raise ContractError(
            "INVALID_TOOL_INPUT", "text_markdown must be a string", blockers=("text_markdown",)
        )
    return value


def _optional_mapping(value: object, field_name: str) -> Mapping[str, object] | None:
    if value is None:
        return None
    if not isinstance(value, Mapping) or not all(isinstance(key, str) for key in value):
        raise ContractError(
            "INVALID_TOOL_INPUT", f"{field_name} must be a JSON object", blockers=(field_name,)
        )
    return dict(value)


def _optional_text(value: object) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        raise ContractError(
            "INVALID_TOOL_INPUT",
            "Text input fields must be strings when provided",
            recommended_next_tool="get_spec_context",
        )
    stripped = value.strip()
    return stripped or None


def _optional_text_tuple(value: object, field_name: str) -> tuple[str, ...]:
    if value is None:
        return ()
    if not isinstance(value, Sequence) or isinstance(value, (str, bytes)):
        raise ContractError(
            "INVALID_TOOL_INPUT",
            f"{field_name} must be a list of strings",
            blockers=(field_name,),
            recommended_next_tool="get_spec_context",
        )
    items = []
    for item in value:
        if not isinstance(item, str) or not item.strip():
            raise ContractError(
                "INVALID_TOOL_INPUT",
                f"{field_name} must contain only non-empty strings",
                blockers=(field_name,),
                recommended_next_tool="get_spec_context",
            )
        items.append(item.strip())
    return tuple(items)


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
                recommended_next_tool="get_spec_context",
            ) from exc
    raise ContractError(
        "INVALID_TOOL_INPUT",
        f"{field_name} is required",
        blockers=(field_name,),
        recommended_next_tool="get_spec_context",
    )


def _required_uuid_tuple(value: object, field_name: str) -> tuple[UUID, ...]:
    if not isinstance(value, Sequence) or isinstance(value, (str, bytes)) or not value:
        raise ContractError(
            "INVALID_TOOL_INPUT",
            f"{field_name} must be a non-empty list of UUID strings",
            blockers=(field_name,),
            recommended_next_tool="list_requirements",
        )
    return tuple(_coerce_uuid(item, field_name) for item in value)


def _coerce_uuid(value: object, field_name: str) -> UUID:
    if isinstance(value, UUID):
        return value
    if isinstance(value, str):
        try:
            return UUID(value)
        except ValueError as exc:
            raise ContractError(
                "INVALID_TOOL_INPUT",
                f"{field_name} must contain valid UUID strings",
                blockers=(field_name,),
                recommended_next_tool="list_requirements",
            ) from exc
    raise ContractError(
        "INVALID_TOOL_INPUT",
        f"{field_name} must contain valid UUID strings",
        blockers=(field_name,),
        recommended_next_tool="list_requirements",
    )


def _optional_int(value: object, field_name: str) -> int | None:
    if value is None:
        return None
    if not isinstance(value, int):
        raise ContractError(
            "INVALID_TOOL_INPUT",
            f"{field_name} must be an integer when provided",
            blockers=(field_name,),
            recommended_next_tool="get_spec_context",
        )
    return value


def _optional_bool(value: object, field_name: str, *, default: bool) -> bool:
    if value is None:
        return default
    if not isinstance(value, bool):
        raise ContractError(
            "INVALID_TOOL_INPUT",
            f"{field_name} must be a boolean when provided",
            blockers=(field_name,),
            recommended_next_tool="get_spec_context",
        )
    return value


def _optional_status(value: object) -> str:
    status = _optional_text(value) or "draft"
    if status not in {"draft", "approved", "rejected"}:
        raise ContractError(
            "INVALID_TOOL_INPUT",
            "status must be draft, approved, or rejected",
            blockers=("status",),
            recommended_next_tool="get_spec_context",
        )
    return status
