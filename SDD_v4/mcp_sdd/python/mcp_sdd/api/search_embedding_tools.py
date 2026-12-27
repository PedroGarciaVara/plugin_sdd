"""Domain-facing search and embedding API tool contracts and callables."""

import re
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

SECRET_INPUT_FIELDS = frozenset(
    {"api_key", "embedding_api_key", "provider_secret", "secret", "secret_value"}
)
ENV_VAR_NAME_PATTERN = re.compile(r"^[A-Z_][A-Z0-9_]*$")

SEARCH_EMBEDDING_TOOLS: tuple[ToolDescriptor, ...] = (
    ToolDescriptor(
        name="search_knowledge",
        description="Search structured SDD knowledge within one resolved project.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "search_text",
            "artifact_types",
            "phases",
            "statuses",
            "tags",
            "limit",
        ),
    ),
    ToolDescriptor(
        name="semantic_search_knowledge",
        description="Search indexed SDD chunks after applying project and domain filters.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "search_text",
            "artifact_types",
            "phases",
            "statuses",
            "tags",
            "include_stale",
            "limit",
        ),
    ),
    ToolDescriptor(
        name="upsert_embedding_model_config",
        description="Create or update a provider-agnostic embedding configuration.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "provider_key",
            "model_name",
            "api_base_url",
            "api_key_env_var",
            "dimensions",
            "task_mode",
            "is_default",
            "status",
            "idempotency_key",
            "expected_version",
        ),
    ),
    ToolDescriptor(
        name="get_embedding_model_config",
        description="Return the active embedding configuration metadata for a project.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "embedding_config_id",
            "provider_key",
            "include_disabled",
        ),
    ),
    ToolDescriptor(
        name="index_artifact_embedding",
        description="Queue embedding work for one project/change-scoped artifact chunk.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "artifact_id",
            "artifact_version_id",
            "phase",
            "content_hash",
            "chunk_text",
            "chunk_index",
            "embedding_config_id",
            "idempotency_key",
        ),
    ),
    ToolDescriptor(
        name="mark_artifact_embeddings_stale",
        description="Mark existing embeddings stale for one artifact or artifact version.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "artifact_id",
            "artifact_version_id",
            "reason",
            "idempotency_key",
        ),
    ),
    ToolDescriptor(
        name="get_embedding_status",
        description="Return embedding job and chunk status for a project or artifact.",
        input_fields=(
            "project_id",
            "project_name",
            "local_path",
            "gitlab_repository_url",
            "change_id",
            "artifact_id",
            "embedding_job_id",
            "include_stale",
        ),
    ),
)


@dataclass(frozen=True)
class SearchKnowledgeInput:
    """Structured search request scoped by project and optional change filters."""

    project_locator: ProjectLocator
    search_text: str
    change_id: UUID | None = None
    artifact_types: tuple[str, ...] = ()
    phases: tuple[str, ...] = ()
    statuses: tuple[str, ...] = ()
    tags: tuple[str, ...] = ()
    limit: int = 10

    @classmethod
    def from_mapping(cls, payload: Mapping[str, object]) -> "SearchKnowledgeInput":
        _reject_forbidden_inputs(payload)
        return cls(
            project_locator=ProjectLocator.from_mapping(payload),
            search_text=_required_text(payload, "search_text"),
            change_id=_optional_uuid(payload.get("change_id"), "change_id"),
            artifact_types=_optional_text_tuple(payload.get("artifact_types"), "artifact_types"),
            phases=_optional_text_tuple(payload.get("phases"), "phases"),
            statuses=_optional_text_tuple(payload.get("statuses"), "statuses"),
            tags=_optional_text_tuple(payload.get("tags"), "tags"),
            limit=_optional_positive_int(payload.get("limit"), "limit", default=10),
        )


@dataclass(frozen=True)
class SemanticSearchKnowledgeInput(SearchKnowledgeInput):
    """Semantic search request with stale embedding controls."""

    include_stale: bool = False

    @classmethod
    def from_mapping(cls, payload: Mapping[str, object]) -> "SemanticSearchKnowledgeInput":
        base = SearchKnowledgeInput.from_mapping(payload)
        return cls(
            project_locator=base.project_locator,
            search_text=base.search_text,
            change_id=base.change_id,
            artifact_types=base.artifact_types,
            phases=base.phases,
            statuses=base.statuses,
            tags=base.tags,
            limit=base.limit,
            include_stale=_optional_bool(payload.get("include_stale"), "include_stale"),
        )


@dataclass(frozen=True)
class EmbeddingModelConfigInput:
    """Provider-agnostic embedding configuration metadata."""

    project_locator: ProjectLocator
    provider_key: str
    model_name: str
    api_base_url: str | None = None
    api_key_env_var: str | None = None
    dimensions: int | None = None
    task_mode: str | None = None
    is_default: bool = False
    status: str = "active"
    idempotency_key: str | None = None
    expected_version: int | None = None

    @classmethod
    def from_mapping(cls, payload: Mapping[str, object]) -> "EmbeddingModelConfigInput":
        _reject_forbidden_inputs(payload)
        return cls(
            project_locator=ProjectLocator.from_mapping(payload),
            provider_key=_required_text(payload, "provider_key"),
            model_name=_required_text(payload, "model_name"),
            api_base_url=_optional_text(payload.get("api_base_url"), "api_base_url"),
            api_key_env_var=_optional_env_var(payload.get("api_key_env_var")),
            dimensions=_optional_positive_int(payload.get("dimensions"), "dimensions"),
            task_mode=_optional_text(payload.get("task_mode"), "task_mode"),
            is_default=_optional_bool(payload.get("is_default"), "is_default"),
            status=_optional_status(payload.get("status"), default="active"),
            idempotency_key=_optional_text(payload.get("idempotency_key"), "idempotency_key"),
            expected_version=_optional_positive_int(
                payload.get("expected_version"),
                "expected_version",
            ),
        )


@dataclass(frozen=True)
class EmbeddingConfigLookupInput:
    """Lookup contract for embedding configuration metadata."""

    project_locator: ProjectLocator
    embedding_config_id: UUID | None = None
    provider_key: str | None = None
    include_disabled: bool = False

    @classmethod
    def from_mapping(cls, payload: Mapping[str, object]) -> "EmbeddingConfigLookupInput":
        _reject_forbidden_inputs(payload)
        return cls(
            project_locator=ProjectLocator.from_mapping(payload),
            embedding_config_id=_optional_uuid(
                payload.get("embedding_config_id"),
                "embedding_config_id",
            ),
            provider_key=_optional_text(payload.get("provider_key"), "provider_key"),
            include_disabled=_optional_bool(payload.get("include_disabled"), "include_disabled"),
        )


@dataclass(frozen=True)
class IndexArtifactEmbeddingInput:
    """Embedding job request for one functional artifact chunk."""

    project_locator: ProjectLocator
    change_id: UUID
    artifact_id: UUID
    artifact_version_id: UUID
    phase: str
    content_hash: str
    chunk_text: str
    chunk_index: int
    embedding_config_id: UUID | None = None
    idempotency_key: str | None = None

    @classmethod
    def from_mapping(cls, payload: Mapping[str, object]) -> "IndexArtifactEmbeddingInput":
        _reject_forbidden_inputs(payload)
        return cls(
            project_locator=ProjectLocator.from_mapping(payload),
            change_id=_required_uuid(payload, "change_id"),
            artifact_id=_required_uuid(payload, "artifact_id"),
            artifact_version_id=_required_uuid(payload, "artifact_version_id"),
            phase=_required_text(payload, "phase"),
            content_hash=_required_text(payload, "content_hash"),
            chunk_text=_required_text(payload, "chunk_text"),
            chunk_index=_required_positive_int(
                payload.get("chunk_index"),
                "chunk_index",
                allow_zero=True,
            ),
            embedding_config_id=_optional_uuid(
                payload.get("embedding_config_id"),
                "embedding_config_id",
            ),
            idempotency_key=_optional_text(payload.get("idempotency_key"), "idempotency_key"),
        )


@dataclass(frozen=True)
class MarkArtifactEmbeddingsStaleInput:
    """Request to invalidate existing embeddings for an artifact."""

    project_locator: ProjectLocator
    change_id: UUID | None
    artifact_id: UUID
    artifact_version_id: UUID | None = None
    reason: str | None = None
    idempotency_key: str | None = None

    @classmethod
    def from_mapping(cls, payload: Mapping[str, object]) -> "MarkArtifactEmbeddingsStaleInput":
        _reject_forbidden_inputs(payload)
        return cls(
            project_locator=ProjectLocator.from_mapping(payload),
            change_id=_optional_uuid(payload.get("change_id"), "change_id"),
            artifact_id=_required_uuid(payload, "artifact_id"),
            artifact_version_id=_optional_uuid(
                payload.get("artifact_version_id"),
                "artifact_version_id",
            ),
            reason=_optional_text(payload.get("reason"), "reason"),
            idempotency_key=_optional_text(payload.get("idempotency_key"), "idempotency_key"),
        )


@dataclass(frozen=True)
class EmbeddingStatusInput:
    """Status lookup for embedding jobs and chunks."""

    project_locator: ProjectLocator
    change_id: UUID | None = None
    artifact_id: UUID | None = None
    embedding_job_id: UUID | None = None
    include_stale: bool = False

    @classmethod
    def from_mapping(cls, payload: Mapping[str, object]) -> "EmbeddingStatusInput":
        _reject_forbidden_inputs(payload)
        return cls(
            project_locator=ProjectLocator.from_mapping(payload),
            change_id=_optional_uuid(payload.get("change_id"), "change_id"),
            artifact_id=_optional_uuid(payload.get("artifact_id"), "artifact_id"),
            embedding_job_id=_optional_uuid(payload.get("embedding_job_id"), "embedding_job_id"),
            include_stale=_optional_bool(payload.get("include_stale"), "include_stale"),
        )


@dataclass(frozen=True)
class KnowledgeSearchResult:
    """Minimal structured search result for SDD knowledge."""

    artifact_id: UUID
    artifact_type: str
    status: str
    current_version: int
    title: str | None = None
    phase: str | None = None
    change_id: UUID | None = None
    traceability: tuple[Mapping[str, object], ...] = ()
    snippet: str | None = None
    score: float | None = None
    is_stale: bool = False
    content_hash: str | None = None


@dataclass(frozen=True)
class KnowledgeSearchPackage:
    """Repository result for textual or semantic knowledge search."""

    results: tuple[KnowledgeSearchResult, ...]
    filters_applied: Mapping[str, object]
    ranking: str


@dataclass(frozen=True)
class EmbeddingModelConfigSummary:
    """Safe embedding provider metadata returned by repositories."""

    embedding_config_id: UUID
    provider_key: str
    model_name: str
    current_version: int
    api_base_url: str | None = None
    api_key_env_var: str | None = None
    dimensions: int | None = None
    task_mode: str | None = None
    is_default: bool = False
    status: str = "active"


@dataclass(frozen=True)
class EmbeddingJobSummary:
    """Embedding job summary without provider-specific execution details."""

    embedding_job_id: UUID
    artifact_id: UUID
    artifact_version_id: UUID
    status: str
    chunk_index: int
    current_version: int = 1
    change_id: UUID | None = None
    phase: str | None = None
    embedding_config_id: UUID | None = None
    is_stale: bool = False
    message: str | None = None


@dataclass(frozen=True)
class EmbeddingStatusPackage:
    """Project-scoped embedding status package."""

    jobs: tuple[EmbeddingJobSummary, ...]
    counts_by_status: Mapping[str, int]
    stale_artifact_ids: tuple[UUID, ...] = ()


class SearchEmbeddingToolRepository(Protocol):
    """Persistence boundary required by search and embedding callables."""

    def find_projects(
        self,
        *,
        project_id: UUID | None = None,
        project_name: str | None = None,
        local_path: str | None = None,
        gitlab_repository_url: str | None = None,
    ) -> Sequence[ProjectResolutionCandidate]: ...

    def search_knowledge(
        self,
        project_id: UUID,
        request: SearchKnowledgeInput,
    ) -> KnowledgeSearchPackage: ...

    def semantic_search_knowledge(
        self,
        project_id: UUID,
        request: SemanticSearchKnowledgeInput,
    ) -> KnowledgeSearchPackage: ...

    def upsert_embedding_model_config(
        self,
        project_id: UUID,
        request: EmbeddingModelConfigInput,
    ) -> EmbeddingModelConfigSummary: ...

    def get_embedding_model_config(
        self,
        project_id: UUID,
        request: EmbeddingConfigLookupInput,
    ) -> EmbeddingModelConfigSummary: ...

    def index_artifact_embedding(
        self,
        project_id: UUID,
        request: IndexArtifactEmbeddingInput,
    ) -> EmbeddingJobSummary: ...

    def mark_artifact_embeddings_stale(
        self,
        project_id: UUID,
        request: MarkArtifactEmbeddingsStaleInput,
    ) -> EmbeddingStatusPackage: ...

    def get_embedding_status(
        self,
        project_id: UUID,
        request: EmbeddingStatusInput,
    ) -> EmbeddingStatusPackage: ...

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


def search_knowledge(
    payload: Mapping[str, object],
    *,
    repository: SearchEmbeddingToolRepository,
) -> ResponseEnvelope:
    project_id: UUID | None = None
    change_id: UUID | None = None
    try:
        request = SearchKnowledgeInput.from_mapping(payload)
        change_id = request.change_id
        project_id = _resolve_project(request.project_locator, repository).project_id
        package = repository.search_knowledge(project_id, request)
    except DomainError as error:
        return ResponseEnvelope.from_error(error, project_id=project_id, change_id=change_id)

    return _search_success(
        project_id=project_id,
        change_id=change_id,
        package=package,
        message="Knowledge search resolved",
    )


def semantic_search_knowledge(
    payload: Mapping[str, object],
    *,
    repository: SearchEmbeddingToolRepository,
) -> ResponseEnvelope:
    project_id: UUID | None = None
    change_id: UUID | None = None
    try:
        request = SemanticSearchKnowledgeInput.from_mapping(payload)
        change_id = request.change_id
        project_id = _resolve_project(request.project_locator, repository).project_id
        package = repository.semantic_search_knowledge(project_id, request)
    except DomainError as error:
        return ResponseEnvelope.from_error(error, project_id=project_id, change_id=change_id)

    return _search_success(
        project_id=project_id,
        change_id=change_id,
        package=package,
        message="Semantic knowledge search resolved",
    )


def upsert_embedding_model_config(
    payload: Mapping[str, object],
    *,
    repository: SearchEmbeddingToolRepository,
) -> ResponseEnvelope:
    project_id: UUID | None = None
    try:
        request = EmbeddingModelConfigInput.from_mapping(payload)
        project_id = _resolve_write_project(request.project_locator, repository).project_id
        idempotency_key = require_idempotency_key(request.idempotency_key)

        def execute() -> ResponseEnvelope:
            config = repository.upsert_embedding_model_config(project_id, request)
            return _embedding_config_success(
                project_id=project_id,
                config=config,
                message="Embedding model config upserted",
            )

        return _idempotent_response(
            repository=repository,
            project_id=project_id,
            tool_name="upsert_embedding_model_config",
            idempotency_key=idempotency_key,
            payload=payload,
            execute=execute,
        )
    except DomainError as error:
        return ResponseEnvelope.from_error(error, project_id=project_id)


def get_embedding_model_config(
    payload: Mapping[str, object],
    *,
    repository: SearchEmbeddingToolRepository,
) -> ResponseEnvelope:
    project_id: UUID | None = None
    try:
        request = EmbeddingConfigLookupInput.from_mapping(payload)
        project_id = _resolve_project(request.project_locator, repository).project_id
        config = repository.get_embedding_model_config(project_id, request)
    except DomainError as error:
        return ResponseEnvelope.from_error(error, project_id=project_id)

    return _embedding_config_success(
        project_id=project_id,
        config=config,
        message="Embedding model config resolved",
    )


def index_artifact_embedding(
    payload: Mapping[str, object],
    *,
    repository: SearchEmbeddingToolRepository,
) -> ResponseEnvelope:
    project_id: UUID | None = None
    change_id: UUID | None = None
    try:
        request = IndexArtifactEmbeddingInput.from_mapping(payload)
        change_id = request.change_id
        project_id = _resolve_write_project(request.project_locator, repository).project_id
        idempotency_key = require_idempotency_key(request.idempotency_key)

        def execute() -> ResponseEnvelope:
            job = repository.index_artifact_embedding(project_id, request)
            return _embedding_job_success(
                project_id=project_id,
                change_id=change_id,
                job=job,
                message="Artifact embedding job queued",
            )

        return _idempotent_response(
            repository=repository,
            project_id=project_id,
            tool_name="index_artifact_embedding",
            idempotency_key=idempotency_key,
            payload=payload,
            execute=execute,
        )
    except DomainError as error:
        return ResponseEnvelope.from_error(error, project_id=project_id, change_id=change_id)


def mark_artifact_embeddings_stale(
    payload: Mapping[str, object],
    *,
    repository: SearchEmbeddingToolRepository,
) -> ResponseEnvelope:
    project_id: UUID | None = None
    change_id: UUID | None = None
    try:
        request = MarkArtifactEmbeddingsStaleInput.from_mapping(payload)
        change_id = request.change_id
        project_id = _resolve_write_project(request.project_locator, repository).project_id
        idempotency_key = require_idempotency_key(request.idempotency_key)

        def execute() -> ResponseEnvelope:
            status = repository.mark_artifact_embeddings_stale(project_id, request)
            return _embedding_status_success(
                project_id=project_id,
                change_id=change_id,
                status=status,
                message="Artifact embeddings marked stale",
            )

        return _idempotent_response(
            repository=repository,
            project_id=project_id,
            tool_name="mark_artifact_embeddings_stale",
            idempotency_key=idempotency_key,
            payload=payload,
            execute=execute,
        )
    except DomainError as error:
        return ResponseEnvelope.from_error(error, project_id=project_id, change_id=change_id)


def get_embedding_status(
    payload: Mapping[str, object],
    *,
    repository: SearchEmbeddingToolRepository,
) -> ResponseEnvelope:
    project_id: UUID | None = None
    change_id: UUID | None = None
    try:
        request = EmbeddingStatusInput.from_mapping(payload)
        change_id = request.change_id
        project_id = _resolve_project(request.project_locator, repository).project_id
        status = repository.get_embedding_status(project_id, request)
    except DomainError as error:
        return ResponseEnvelope.from_error(error, project_id=project_id, change_id=change_id)

    return _embedding_status_success(
        project_id=project_id,
        change_id=change_id,
        status=status,
        message="Embedding status resolved",
    )


def _search_success(
    *,
    project_id: UUID,
    change_id: UUID | None,
    package: KnowledgeSearchPackage,
    message: str,
) -> ResponseEnvelope:
    return ResponseEnvelope.success(
        project_id=project_id,
        change_id=change_id,
        message=message,
        metadata={
            "results": tuple(_search_result(result) for result in package.results),
            "filters_applied": dict(package.filters_applied),
            "ranking": package.ranking,
        },
    )


def _embedding_config_success(
    *,
    project_id: UUID,
    config: EmbeddingModelConfigSummary,
    message: str,
) -> ResponseEnvelope:
    return ResponseEnvelope.success(
        project_id=project_id,
        artifacts=(
            ArtifactReference(
                artifact_id=config.embedding_config_id,
                artifact_type="embedding_model_config",
                current_version=config.current_version,
            ),
        ),
        current_version=config.current_version,
        message=message,
        metadata=_embedding_config_metadata(config),
    )


def _embedding_job_success(
    *,
    project_id: UUID,
    change_id: UUID | None,
    job: EmbeddingJobSummary,
    message: str,
) -> ResponseEnvelope:
    return ResponseEnvelope.success(
        project_id=project_id,
        change_id=change_id,
        artifacts=(
            ArtifactReference(
                artifact_id=job.embedding_job_id,
                artifact_type="embedding_job",
                current_version=job.current_version,
            ),
        ),
        current_version=job.current_version,
        relations=("artifact->embedding_job",),
        message=message,
        metadata=_embedding_job_metadata(job),
    )


def _embedding_status_success(
    *,
    project_id: UUID,
    change_id: UUID | None,
    status: EmbeddingStatusPackage,
    message: str,
) -> ResponseEnvelope:
    return ResponseEnvelope.success(
        project_id=project_id,
        change_id=change_id,
        message=message,
        metadata={
            "jobs": tuple(_embedding_job_metadata(job) for job in status.jobs),
            "counts_by_status": dict(status.counts_by_status),
            "stale_artifact_ids": tuple(
                str(artifact_id) for artifact_id in status.stale_artifact_ids
            ),
        },
    )


def _search_result(result: KnowledgeSearchResult) -> Mapping[str, object]:
    payload: dict[str, object] = {
        "artifact_id": str(result.artifact_id),
        "artifact_type": result.artifact_type,
        "status": result.status,
        "current_version": result.current_version,
        "traceability": result.traceability,
        "is_stale": result.is_stale,
    }
    if result.title is not None:
        payload["title"] = result.title
    if result.phase is not None:
        payload["phase"] = result.phase
    if result.change_id is not None:
        payload["change_id"] = str(result.change_id)
    if result.snippet is not None:
        payload["snippet"] = result.snippet
    if result.score is not None:
        payload["score"] = result.score
    return payload


def _embedding_config_metadata(config: EmbeddingModelConfigSummary) -> Mapping[str, object]:
    payload: dict[str, object] = {
        "embedding_config_id": str(config.embedding_config_id),
        "provider_key": config.provider_key,
        "model_name": config.model_name,
        "status": config.status,
        "is_default": config.is_default,
    }
    if config.api_base_url is not None:
        payload["api_base_url"] = config.api_base_url
    if config.api_key_env_var is not None:
        payload["api_key_env_var"] = config.api_key_env_var
    if config.dimensions is not None:
        payload["dimensions"] = config.dimensions
    if config.task_mode is not None:
        payload["task_mode"] = config.task_mode
    return payload


def _embedding_job_metadata(job: EmbeddingJobSummary) -> Mapping[str, object]:
    payload: dict[str, object] = {
        "embedding_job_id": str(job.embedding_job_id),
        "artifact_id": str(job.artifact_id),
        "artifact_version_id": str(job.artifact_version_id),
        "status": job.status,
        "chunk_index": job.chunk_index,
        "is_stale": job.is_stale,
    }
    if job.change_id is not None:
        payload["change_id"] = str(job.change_id)
    if job.phase is not None:
        payload["phase"] = job.phase
    if job.embedding_config_id is not None:
        payload["embedding_config_id"] = str(job.embedding_config_id)
    if job.message is not None:
        payload["message"] = job.message
    return payload


def _resolve_project(
    locator: ProjectLocator,
    repository: SearchEmbeddingToolRepository,
) -> ProjectResolutionCandidate:
    return resolve_project_contract(
        locator,
        repository.find_projects(**locator.locator_values),
    )


def _resolve_write_project(
    locator: ProjectLocator,
    repository: SearchEmbeddingToolRepository,
) -> ProjectResolutionCandidate:
    return resolve_write_project_contract(
        locator,
        repository.find_projects(**locator.locator_values),
    )


def _idempotent_response(
    *,
    repository: SearchEmbeddingToolRepository,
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


def _reject_forbidden_inputs(payload: Mapping[str, object]) -> None:
    reject_arbitrary_sql_fields(payload)
    secret_fields = sorted(SECRET_INPUT_FIELDS.intersection(payload))
    if secret_fields:
        raise ContractError(
            "SECRET_INPUT_NOT_ALLOWED",
            "Embedding contracts accept secret environment variable names, not secret values",
            blockers=secret_fields,
            recommended_next_tool="upsert_embedding_model_config",
        )


def _required_text(payload: Mapping[str, object], field_name: str) -> str:
    value = _optional_text(payload.get(field_name), field_name)
    if value is None:
        raise ContractError(
            "INVALID_TOOL_INPUT",
            f"{field_name} is required",
            blockers=(field_name,),
            recommended_next_tool="get_change_context",
        )
    return value


def _optional_text(value: object, field_name: str) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        raise ContractError(
            "INVALID_TOOL_INPUT",
            f"{field_name} must be a string when provided",
            blockers=(field_name,),
            recommended_next_tool="get_change_context",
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
            recommended_next_tool="get_change_context",
        )
    items: list[str] = []
    for item in value:
        if not isinstance(item, str) or not item.strip():
            raise ContractError(
                "INVALID_TOOL_INPUT",
                f"{field_name} must contain only non-empty strings",
                blockers=(field_name,),
                recommended_next_tool="get_change_context",
            )
        items.append(item.strip())
    return tuple(items)


def _optional_bool(value: object, field_name: str) -> bool:
    if value is None:
        return False
    if isinstance(value, bool):
        return value
    raise ContractError(
        "INVALID_TOOL_INPUT",
        f"{field_name} must be a boolean",
        blockers=(field_name,),
        recommended_next_tool="get_change_context",
    )


def _optional_positive_int(
    value: object,
    field_name: str,
    *,
    default: int | None = None,
    allow_zero: bool = False,
) -> int | None:
    if value is None:
        return default
    return _coerce_bounded_int(value, field_name, allow_zero=allow_zero)


def _required_positive_int(
    value: object,
    field_name: str,
    *,
    allow_zero: bool = False,
) -> int:
    if value is None:
        raise ContractError(
            "INVALID_TOOL_INPUT",
            f"{field_name} is required",
            blockers=(field_name,),
            recommended_next_tool="get_change_context",
        )
    return _coerce_bounded_int(value, field_name, allow_zero=allow_zero)


def _coerce_bounded_int(value: object, field_name: str, *, allow_zero: bool) -> int:
    if not isinstance(value, int):
        raise ContractError(
            "INVALID_TOOL_INPUT",
            f"{field_name} must be an integer",
            blockers=(field_name,),
            recommended_next_tool="get_change_context",
        )
    minimum = 0 if allow_zero else 1
    if value < minimum:
        raise ContractError(
            "INVALID_TOOL_INPUT",
            f"{field_name} must be greater than or equal to {minimum}",
            blockers=(field_name,),
            recommended_next_tool="get_change_context",
        )
    return value


def _optional_status(value: object, *, default: str) -> str:
    status = _optional_text(value, "status") or default
    if status not in {"active", "disabled", "deprecated"}:
        raise ContractError(
            "INVALID_TOOL_INPUT",
            "status is not valid for embedding configs",
            blockers=("status",),
            recommended_next_tool="upsert_embedding_model_config",
        )
    return status


def _optional_env_var(value: object) -> str | None:
    name = _optional_text(value, "api_key_env_var")
    if name is None:
        return None
    if not ENV_VAR_NAME_PATTERN.fullmatch(name):
        raise ContractError(
            "SECRET_INPUT_NOT_ALLOWED",
            "api_key_env_var must be an environment variable name, not a secret value",
            blockers=("api_key_env_var",),
            recommended_next_tool="upsert_embedding_model_config",
        )
    return name


def _required_uuid(payload: Mapping[str, object], field_name: str) -> UUID:
    value = _optional_uuid(payload.get(field_name), field_name)
    if value is None:
        raise ContractError(
            "INVALID_TOOL_INPUT",
            f"{field_name} is required",
            blockers=(field_name,),
            recommended_next_tool="get_change_context",
        )
    return value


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
