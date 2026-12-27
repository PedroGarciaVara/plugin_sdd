"""Common MCP/API contracts shared by future domain tools."""

import hashlib
import json
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field, fields
from datetime import date, datetime
from typing import Any, Literal
from uuid import UUID

from mcp_sdd.domain.core import (
    PROJECT_NOT_FOUND,
    DomainError,
    ProjectRef,
    ensure_project_can_write,
)
from mcp_sdd.domain.errors import IDEMPOTENCY_CONFLICT, PROJECT_AMBIGUOUS, get_error_definition

PROJECT_LOCATOR_FIELDS = frozenset(
    {"project_id", "project_name", "local_path", "gitlab_repository_url"}
)
ARBITRARY_SQL_INPUT_FIELDS = frozenset(
    {
        "crud_operation",
        "database_query",
        "raw_query",
        "raw_sql",
        "query",
        "query_sql",
        "sql",
        "sql_query",
        "statement_sql",
        "table",
        "table_name",
    }
)


class ContractError(DomainError):
    """API contract validation failure with actionable metadata."""

    def __init__(
        self,
        error_code: str,
        message: str,
        *,
        blockers: Sequence[str] = (),
        recommended_next_tool: str | None = None,
    ) -> None:
        super().__init__(error_code, message)
        self.blockers = tuple(blockers)
        self.recommended_next_tool = recommended_next_tool


@dataclass(frozen=True)
class ProjectLocator:
    """Explicit project locator accepted by every project-scoped tool."""

    project_id: UUID | None = None
    project_name: str | None = None
    local_path: str | None = None
    gitlab_repository_url: str | None = None

    @classmethod
    def from_mapping(cls, payload: Mapping[str, Any]) -> "ProjectLocator":
        _reject_arbitrary_sql_fields(payload)

        values = {
            "project_id": _optional_uuid(payload.get("project_id")),
            "project_name": _optional_text(payload.get("project_name")),
            "local_path": _optional_text(payload.get("local_path")),
            "gitlab_repository_url": _optional_text(payload.get("gitlab_repository_url")),
        }
        locator = cls(**values)
        locator.ensure_present()
        return locator

    def ensure_present(self) -> None:
        if not self.locator_values:
            raise ContractError(
                PROJECT_NOT_FOUND,
                "At least one project locator is required",
                blockers=tuple(sorted(PROJECT_LOCATOR_FIELDS)),
                recommended_next_tool="resolve_project",
            )

    @property
    def locator_values(self) -> dict[str, UUID | str]:
        return {
            key: value
            for key, value in {
                "project_id": self.project_id,
                "project_name": self.project_name,
                "local_path": self.local_path,
                "gitlab_repository_url": self.gitlab_repository_url,
            }.items()
            if value is not None
        }


@dataclass(frozen=True)
class ProjectResolutionCandidate:
    """Canonical project identity returned by a repository-specific resolver."""

    project_id: UUID
    project_name: str
    local_path: str
    gitlab_repository_url: str | None = None
    current_version: int = 1
    status: str = "active"


@dataclass(frozen=True)
class StoredIdempotencyRecord:
    """Persisted idempotency result for strict write replay."""

    payload_hash: str
    payload: Mapping[str, object]
    response_envelope: Mapping[str, object]


SingleFlowClassification = Literal["SIN_FLUJO", "FLUJO_UNICO", "MULTI_FLUJO"]


@dataclass(frozen=True)
class SingleFlowV1Flow:
    """One representative change in the project's flow inventory."""

    change_id: UUID
    change_key: str
    status: str
    canonical: bool


@dataclass(frozen=True)
class SingleFlowV1Renumbering:
    """One proposed requirement-key change in the read-only preview."""

    requirement_id: UUID
    old_key: str
    new_key: str


@dataclass(frozen=True)
class SingleFlowV1Blocker:
    """A public blocker explaining why a reconciliation may need attention."""

    code: str
    message: str
    artifact_id: UUID | None = None


@dataclass(frozen=True)
class SingleFlowV1Inventory:
    """Typed single-flow/v1 read response; all collections serialize as arrays."""

    schema_version: Literal[1]
    project_name: str
    classification: SingleFlowClassification
    flow_count: int
    canonical_change_id: UUID | None
    snapshot_digest: str
    flows: list[SingleFlowV1Flow] = field(default_factory=list)
    renumberings: list[SingleFlowV1Renumbering] = field(default_factory=list)
    blockers: list[SingleFlowV1Blocker] = field(default_factory=list)


SINGLE_FLOW_V1_RESPONSE_SCHEMA: Mapping[str, object] = {
    "type": "object",
    "additionalProperties": False,
    "required": [
        "schema_version",
        "project_name",
        "classification",
        "flow_count",
        "canonical_change_id",
        "snapshot_digest",
        "flows",
        "renumberings",
        "blockers",
    ],
    "properties": {
        "schema_version": {"type": "integer", "const": 1},
        "project_name": {"type": "string"},
        "classification": {
            "type": "string",
            "enum": ["SIN_FLUJO", "FLUJO_UNICO", "MULTI_FLUJO"],
        },
        "flow_count": {"type": "integer", "minimum": 0},
        "canonical_change_id": {
            "type": ["string", "null"],
            "format": "uuid",
        },
        "snapshot_digest": {"type": "string", "minLength": 1},
        "flows": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["change_id", "change_key", "status", "canonical"],
                "properties": {
                    "change_id": {"type": "string", "format": "uuid"},
                    "change_key": {"type": "string"},
                    "status": {"type": "string"},
                    "canonical": {"type": "boolean"},
                },
            },
        },
        "renumberings": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["requirement_id", "old_key", "new_key"],
                "properties": {
                    "requirement_id": {"type": "string", "format": "uuid"},
                    "old_key": {"type": "string"},
                    "new_key": {"type": "string"},
                },
            },
        },
        "blockers": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["code", "message"],
                "properties": {
                    "code": {"type": "string"},
                    "message": {"type": "string"},
                    "artifact_id": {
                        "type": ["string", "null"],
                        "format": "uuid",
                    },
                },
            },
        },
    },
}

SINGLE_FLOW_V1_TOOL_CATALOG_ENTRY: Mapping[str, object] = {
    "name": "get_sdd_flow_inventory",
    "description": (
        "Read one project's single-flow/v1 inventory and deterministic "
        "reconciliation preview; does not apply the preview."
    ),
    "inputSchema": {
        "type": "object",
        "additionalProperties": False,
        "properties": {
            "project_id": {"type": "string", "format": "uuid"},
            "project_name": {"type": "string"},
            "local_path": {"type": "string"},
            "gitlab_repository_url": {"type": "string"},
            "change_id": {"type": "string", "format": "uuid"},
        },
        "anyOf": [
            {"required": ["project_id"]},
            {"required": ["project_name"]},
            {"required": ["local_path"]},
            {"required": ["gitlab_repository_url"]},
        ],
    },
    "outputSchema": {
        "anyOf": [
            {
                "type": "object",
                "additionalProperties": False,
                "required": [
                    "ok",
                    "project_id",
                    "change_id",
                    "current_version",
                    "error_code",
                    "message",
                    "blockers",
                    "recommended_next_tool",
                    "metadata",
                ],
                "properties": {
                    "ok": {"const": True},
                    "project_id": {"type": "string", "format": "uuid"},
                    "change_id": {"type": ["string", "null"], "format": "uuid"},
                    "current_version": {"type": ["integer", "null"]},
                    "error_code": {"type": "null"},
                    "message": {"type": "string"},
                    "blockers": {"type": "array", "maxItems": 0},
                    "recommended_next_tool": {"type": "null"},
                    "metadata": SINGLE_FLOW_V1_RESPONSE_SCHEMA,
                },
            },
            {
                "type": "object",
                "additionalProperties": False,
                "required": [
                    "ok",
                    "project_id",
                    "change_id",
                    "current_version",
                    "error_code",
                    "message",
                    "blockers",
                    "recommended_next_tool",
                    "metadata",
                ],
                "properties": {
                    "ok": {"const": False},
                    "project_id": {"type": ["string", "null"], "format": "uuid"},
                    "change_id": {"type": ["string", "null"], "format": "uuid"},
                    "current_version": {"type": "null"},
                    "error_code": {"type": "string"},
                    "message": {"type": "string"},
                    "blockers": {"type": "array", "items": {"type": "string"}},
                    "recommended_next_tool": {"type": ["string", "null"]},
                    "metadata": {"type": "object", "maxProperties": 0},
                },
            },
        ],
    },
    "inventorySchema": SINGLE_FLOW_V1_RESPONSE_SCHEMA,
    "annotations": {
        "readOnlyHint": True,
        "destructiveHint": False,
    },
}


def resolve_project_contract(
    locator: ProjectLocator,
    candidates: Sequence[ProjectResolutionCandidate],
) -> ProjectResolutionCandidate:
    """Resolve a locator result set into exactly one canonical project."""

    locator.ensure_present()
    if not candidates:
        raise ContractError(
            PROJECT_NOT_FOUND,
            "Project locator did not resolve an existing project",
            blockers=tuple(locator.locator_values),
            recommended_next_tool="register_project",
        )
    if len(candidates) > 1:
        raise ContractError(
            PROJECT_AMBIGUOUS,
            "Project locator resolved more than one project",
            blockers=[str(candidate.project_id) for candidate in candidates],
            recommended_next_tool="resolve_project",
        )
    return candidates[0]


def resolve_write_project_contract(
    locator: ProjectLocator,
    candidates: Sequence[ProjectResolutionCandidate],
) -> ProjectResolutionCandidate:
    """Resolve and enforce shared project write preconditions."""

    candidate = resolve_project_contract(locator, candidates)
    try:
        ensure_project_can_write(
            ProjectRef(project_id=candidate.project_id, status=candidate.status),
        )
    except DomainError as error:
        definition = get_error_definition(error.error_code)
        error.project_id = candidate.project_id
        if definition is not None:
            error.blockers = definition.default_blockers
            error.recommended_next_tool = definition.recommended_next_tool
        raise
    return candidate


@dataclass(frozen=True)
class ArtifactReference:
    """Canonical artifact identity returned by tool responses."""

    artifact_id: UUID
    artifact_type: str
    current_version: int | None = None


@dataclass(frozen=True)
class ResponseEnvelope:
    """Consistent success/error envelope for MCP/API tool responses."""

    ok: bool
    project_id: UUID | None = None
    change_id: UUID | None = None
    artifacts: tuple[ArtifactReference, ...] = ()
    current_version: int | None = None
    relations: tuple[str, ...] = ()
    error_code: str | None = None
    message: str | None = None
    blockers: tuple[str, ...] = ()
    recommended_next_tool: str | None = None
    metadata: Mapping[str, object] = field(default_factory=dict)

    @classmethod
    def success(
        cls,
        *,
        project_id: UUID,
        change_id: UUID | None = None,
        artifacts: Sequence[ArtifactReference] = (),
        current_version: int | None = None,
        relations: Sequence[str] = (),
        message: str | None = None,
        metadata: Mapping[str, object] | None = None,
    ) -> "ResponseEnvelope":
        return cls(
            ok=True,
            project_id=project_id,
            change_id=change_id,
            artifacts=tuple(artifacts),
            current_version=current_version,
            relations=tuple(relations),
            message=message,
            metadata={} if metadata is None else dict(metadata),
        )

    @classmethod
    def error(
        cls,
        *,
        error_code: str,
        message: str,
        project_id: UUID | None = None,
        change_id: UUID | None = None,
        blockers: Sequence[str] = (),
        recommended_next_tool: str | None = None,
    ) -> "ResponseEnvelope":
        return cls(
            ok=False,
            project_id=project_id,
            change_id=change_id,
            error_code=error_code,
            message=message,
            blockers=tuple(blockers),
            recommended_next_tool=recommended_next_tool,
        )

    @classmethod
    def from_error(
        cls,
        error: DomainError,
        *,
        project_id: UUID | None = None,
        change_id: UUID | None = None,
    ) -> "ResponseEnvelope":
        return cls.error(
            error_code=error.error_code,
            message=str(error),
            project_id=project_id or getattr(error, "project_id", None),
            change_id=change_id,
            blockers=getattr(error, "blockers", ()),
            recommended_next_tool=getattr(error, "recommended_next_tool", None),
        )

    def __post_init__(self) -> None:
        if self.ok and self.error_code is not None:
            raise ValueError("Successful response envelopes cannot include error_code")
        if self.ok and self.blockers:
            raise ValueError("Successful response envelopes cannot include blockers")
        if self.ok and self.recommended_next_tool is not None:
            raise ValueError(
                "Successful response envelopes cannot include recommended_next_tool"
            )
        if not self.ok and (self.error_code is None or self.message is None):
            raise ValueError("Error response envelopes require error_code and message")
        if not self.ok and self.artifacts:
            raise ValueError("Error response envelopes cannot include artifacts")
        if not self.ok and self.current_version is not None:
            raise ValueError("Error response envelopes cannot include current_version")
        if not self.ok and self.relations:
            raise ValueError("Error response envelopes cannot include relations")

    def to_mapping(self) -> Mapping[str, object]:
        """Serialize the envelope to a JSONB-compatible mapping."""

        return _normalize_json_value(
            {
                "ok": self.ok,
                "project_id": self.project_id,
                "change_id": self.change_id,
                "artifacts": [
                    {
                        "artifact_id": artifact.artifact_id,
                        "artifact_type": artifact.artifact_type,
                        "current_version": artifact.current_version,
                    }
                    for artifact in self.artifacts
                ],
                "current_version": self.current_version,
                "relations": self.relations,
                "error_code": self.error_code,
                "message": self.message,
                "blockers": self.blockers,
                "recommended_next_tool": self.recommended_next_tool,
                "metadata": self.metadata,
            }
        )

    @classmethod
    def from_mapping(cls, payload: Mapping[str, object]) -> "ResponseEnvelope":
        """Rehydrate a persisted envelope without re-executing the write."""

        return cls(
            ok=bool(payload["ok"]),
            project_id=_uuid_from_mapping(payload.get("project_id")),
            change_id=_uuid_from_mapping(payload.get("change_id")),
            artifacts=tuple(
                ArtifactReference(
                    artifact_id=UUID(str(artifact["artifact_id"])),
                    artifact_type=str(artifact["artifact_type"]),
                    current_version=artifact.get("current_version"),
                )
                for artifact in payload.get("artifacts", ())
                if isinstance(artifact, Mapping)
            ),
            current_version=payload.get("current_version"),
            relations=tuple(str(relation) for relation in payload.get("relations", ())),
            error_code=None if payload.get("error_code") is None else str(payload["error_code"]),
            message=None if payload.get("message") is None else str(payload["message"]),
            blockers=tuple(str(blocker) for blocker in payload.get("blockers", ())),
            recommended_next_tool=None
            if payload.get("recommended_next_tool") is None
            else str(payload["recommended_next_tool"]),
            metadata=payload.get("metadata", {}),
        )


def contract_field_names(contract_type: type) -> set[str]:
    """Return dataclass field names for contract catalog tests."""

    return {contract_field.name for contract_field in fields(contract_type)}


def canonical_payload(payload: Mapping[str, object]) -> Mapping[str, object]:
    """Return a stable JSON-compatible representation for idempotency hashing."""

    normalized = _normalize_json_value(payload)
    if not isinstance(normalized, Mapping):
        raise TypeError("Canonical payload must be a mapping")
    return normalized


def canonical_payload_hash(payload: Mapping[str, object]) -> str:
    """Hash a canonical payload using stable JSON ordering."""

    encoded = json.dumps(
        canonical_payload(payload),
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def require_idempotency_key(value: object) -> str:
    """Validate mandatory write-tool idempotency keys."""

    if not isinstance(value, str) or not value.strip():
        raise ContractError(
            "INVALID_TOOL_INPUT",
            "idempotency_key is required for write tools",
            blockers=("idempotency_key",),
            recommended_next_tool="get_change_context",
        )
    return value.strip()


def idempotency_payload(
    payload: Mapping[str, object],
    *,
    idempotency_key: str,
) -> Mapping[str, object]:
    """Return payload used for idempotency comparison with normalized key semantics."""

    normalized_payload = dict(payload)
    normalized_payload["idempotency_key"] = idempotency_key
    return canonical_payload(normalized_payload)


def replay_or_conflict(
    *,
    record: StoredIdempotencyRecord | None,
    payload_hash: str,
    project_id: UUID,
    tool_name: str,
    idempotency_key: str,
) -> ResponseEnvelope | None:
    """Return a strict replay or raise when a key is reused with a different payload."""

    if record is None:
        return None
    if record.payload_hash == payload_hash:
        return ResponseEnvelope.from_mapping(record.response_envelope)

    definition = get_error_definition(IDEMPOTENCY_CONFLICT)
    error = DomainError(
        IDEMPOTENCY_CONFLICT,
        "The same idempotency key was used with a different payload.",
    )
    error.project_id = project_id
    error.blockers = (tool_name, idempotency_key)
    if definition is not None:
        error.recommended_next_tool = definition.recommended_next_tool
    raise error


def reject_arbitrary_sql_fields(payload: Mapping[str, Any]) -> None:
    """Reject free-form SQL fields from public MCP/API input contracts."""

    _reject_arbitrary_sql_fields(payload)


def _optional_uuid(value: object) -> UUID | None:
    if value is None or value == "":
        return None
    if isinstance(value, UUID):
        return value
    if isinstance(value, str):
        try:
            return UUID(value)
        except ValueError as exc:
            raise ContractError(
                "INVALID_PROJECT_LOCATOR",
                "project_id must be a valid UUID string when provided",
                blockers=("project_id",),
                recommended_next_tool="resolve_project",
            ) from exc
    raise ContractError(
        "INVALID_PROJECT_LOCATOR",
        "project_id must be a UUID string when provided",
        blockers=("project_id",),
        recommended_next_tool="resolve_project",
    )


def _optional_text(value: object) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        raise ContractError(
            "INVALID_PROJECT_LOCATOR",
            "Project locator text fields must be strings when provided",
            recommended_next_tool="resolve_project",
        )
    stripped = value.strip()
    return stripped or None


def _reject_arbitrary_sql_fields(payload: Mapping[str, Any]) -> None:
    sql_fields = sorted(ARBITRARY_SQL_INPUT_FIELDS.intersection(payload))
    if sql_fields:
        raise ContractError(
            "ARBITRARY_SQL_NOT_ALLOWED",
            "MCP-SDD V1 contracts do not accept arbitrary SQL input",
            blockers=sql_fields,
            recommended_next_tool="get_change_context",
        )


def _normalize_json_value(value: object) -> object:
    if isinstance(value, UUID):
        return str(value)
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, Mapping):
        return {
            str(key): _normalize_json_value(value[key])
            for key in sorted(value, key=lambda item: str(item))
        }
    if isinstance(value, Sequence) and not isinstance(value, (str, bytes)):
        return [_normalize_json_value(item) for item in value]
    return value


def _uuid_from_mapping(value: object) -> UUID | None:
    if value is None:
        return None
    if isinstance(value, UUID):
        return value
    return UUID(str(value))
