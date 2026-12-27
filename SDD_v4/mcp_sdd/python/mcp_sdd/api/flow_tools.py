"""Read-only MCP tools for project-scoped logical-flow inventory."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Protocol
from uuid import UUID

from mcp_sdd.domain.flow_inventory import FlowInventoryError, build_flow_inventory

_LOCATOR_FIELDS = (
    "project_id",
    "project_name",
    "local_path",
    "gitlab_repository_url",
)
_SQL_INPUT_FIELDS = frozenset({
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
})


class FlowInventoryRepository(Protocol):
    """Read-only repository boundary for project flow inventory."""

    def find_projects(
        self,
        *,
        project_id: UUID | None = None,
        project_name: str | None = None,
        local_path: str | None = None,
        gitlab_repository_url: str | None = None,
    ) -> Sequence[object]: ...

    def list_changes(self, project_id: UUID) -> Sequence[Mapping[str, object]]: ...


@dataclass(frozen=True)
class FlowInventoryResponse:
    """Small serializable response contract independent of API runtime modules."""

    ok: bool
    metadata: Mapping[str, object] = field(default_factory=dict)
    project_id: UUID | None = None
    change_id: UUID | None = None
    current_version: int | None = None
    error_code: str | None = None
    message: str | None = None
    blockers: tuple[str, ...] = ()
    recommended_next_tool: str | None = None

    def to_mapping(self) -> Mapping[str, object]:
        return {
            "ok": self.ok,
            "project_id": None if self.project_id is None else str(self.project_id),
            "change_id": None if self.change_id is None else str(self.change_id),
            "current_version": self.current_version,
            "error_code": self.error_code,
            "message": self.message,
            "blockers": list(self.blockers),
            "recommended_next_tool": self.recommended_next_tool,
            "metadata": _json_mapping(self.metadata),
        }

    @classmethod
    def error(
        cls,
        code: str,
        message: str,
        *,
        blockers: Sequence[str] = (),
        next_tool: str | None = None,
    ) -> "FlowInventoryResponse":
        return cls(
            ok=False,
            error_code=code,
            message=message,
            blockers=tuple(blockers),
            recommended_next_tool=next_tool,
        )


FLOW_INVENTORY_TOOL = (
    "get_sdd_flow_inventory",
    "Return a project-scoped read-only flow inventory and deterministic reconciliation preview.",
    (
        "project_id",
        "project_name",
        "local_path",
        "gitlab_repository_url",
        "change_id",
    ),
)


def get_sdd_flow_inventory(
    payload: Mapping[str, object],
    *,
    repository: FlowInventoryRepository,
) -> FlowInventoryResponse:
    """Return one project's flow inventory without applying its preview."""

    try:
        locator = _parse_locator(payload)
        candidates = tuple(repository.find_projects(**locator))
        if getattr(repository, "session", None) is not None:
            candidate = _resolve_sql_candidate(candidates, locator)
        else:
            candidate = _resolve_exact_candidate(candidates, locator)
        project_id = _candidate_uuid(candidate, "project_id")
        project_name = _candidate_text(candidate, "project_name")
        change_id = _optional_uuid(payload.get("change_id"), "change_id")
        state, sql_plan = _load_inventory_state(repository, project_id)
        listed_changes = tuple(repository.list_changes(project_id))
        if change_id is not None and not any(
            _change_id_matches(change, change_id) for change in listed_changes
        ):
            return FlowInventoryResponse.error(
                "CHANGE_NOT_FOUND",
                "The change does not belong to the resolved project.",
                blockers=("change_id",),
                next_tool="list_changes",
            )
        metadata = build_flow_inventory(
            project_id=project_id,
            project_name=project_name,
            state=state,
            listed_changes=listed_changes,
            reconciliation_plan=sql_plan,
        )
    except _InventoryInputError as error:
        return FlowInventoryResponse.error(
            error.code,
            error.message,
            blockers=error.blockers,
            next_tool=error.next_tool,
        )
    except FlowInventoryError as error:
        return FlowInventoryResponse.error("INVALID_FLOW_INVENTORY", str(error))

    return FlowInventoryResponse(
        ok=True,
        project_id=project_id,
        change_id=change_id,
        current_version=_candidate_version(candidate),
        message="Project flow inventory resolved",
        metadata=metadata,
    )


def _parse_locator(payload: Mapping[str, object]) -> dict[str, UUID | str]:
    sql_fields = sorted(_SQL_INPUT_FIELDS.intersection(payload))
    if sql_fields:
        raise _InventoryInputError(
            "ARBITRARY_SQL_NOT_ALLOWED",
            "MCP-SDD V1 contracts do not accept arbitrary SQL input",
            tuple(sql_fields),
            "get_change_context",
        )
    locator: dict[str, UUID | str] = {}
    for field_name in _LOCATOR_FIELDS:
        value = payload.get(field_name)
        if value is None:
            continue
        if field_name == "project_id":
            locator[field_name] = _parse_uuid(value, field_name)
        elif isinstance(value, str):
            normalized = value.strip()
            if normalized:
                locator[field_name] = normalized
        else:
            raise _InventoryInputError(
                "INVALID_PROJECT_LOCATOR",
                "Project locator text fields must be strings when provided.",
                next_tool="resolve_project",
            )
    if not locator:
        raise _InventoryInputError(
            "PROJECT_NOT_FOUND",
            "At least one project locator is required.",
            tuple(_LOCATOR_FIELDS),
            "resolve_project",
        )
    return locator


def _resolve_exact_candidate(
    candidates: Sequence[object],
    locator: Mapping[str, UUID | str],
) -> object:
    exact = [
        candidate
        for candidate in candidates
        if all(_candidate_matches(candidate, key, value) for key, value in locator.items())
    ]
    if not exact:
        raise _InventoryInputError(
            "PROJECT_NOT_FOUND",
            "Project locator did not resolve an existing project.",
            tuple(locator),
            "register_project",
        )
    if len(exact) != 1:
        raise _InventoryInputError(
            "PROJECT_AMBIGUOUS",
            "Project locator resolved more than one project.",
            tuple(locator),
            "resolve_project",
        )
    return exact[0]


def _resolve_sql_candidate(
    candidates: Sequence[object],
    locator: Mapping[str, UUID | str],
) -> object:
    from mcp_sdd.api.contracts import (
        ContractError,
        ProjectLocator,
        resolve_project_contract,
    )

    try:
        return resolve_project_contract(
            ProjectLocator.from_mapping(locator),
            candidates,
        )
    except ContractError as error:
        raise _InventoryInputError(
            error.error_code,
            str(error),
            getattr(error, "blockers", ()),
            getattr(error, "recommended_next_tool", None),
        ) from error


def _candidate_matches(candidate: object, field_name: str, expected: UUID | str) -> bool:
    actual = getattr(candidate, field_name, None)
    if actual is None:
        return False
    if field_name == "project_id":
        try:
            return UUID(str(actual)) == expected
        except (TypeError, ValueError, AttributeError):
            return False
    return isinstance(actual, str) and actual == expected


def _candidate_uuid(candidate: object, field_name: str) -> UUID:
    try:
        return UUID(str(getattr(candidate, field_name)))
    except (TypeError, ValueError, AttributeError) as error:
        raise FlowInventoryError("The resolved project has an invalid UUID.") from error


def _candidate_text(candidate: object, field_name: str) -> str:
    value = getattr(candidate, field_name, None)
    if not isinstance(value, str):
        raise FlowInventoryError("The resolved project is missing its public name.")
    return value


def _candidate_version(candidate: object) -> int | None:
    value = getattr(candidate, "current_version", None)
    return value if isinstance(value, int) and not isinstance(value, bool) else None


def _load_inventory_state(
    repository: FlowInventoryRepository,
    project_id: UUID,
) -> tuple[Mapping[str, object], Mapping[str, object] | None]:
    get_data = getattr(repository, "get_flow_inventory_data", None)
    if callable(get_data):
        state = get_data(project_id)
        if isinstance(state, Mapping):
            return state, None
        raise FlowInventoryError("The repository returned an invalid project snapshot.")

    session = getattr(repository, "session", None)
    if session is None:
        raise FlowInventoryError(
            "The configured repository does not support project flow inventory reads."
        )
    return _load_sql_inventory_state(session, project_id)


def _load_sql_inventory_state(
    session: object,
    project_id: UUID,
) -> tuple[Mapping[str, object], Mapping[str, object]]:
    from sqlalchemy import inspect, select

    if not callable(getattr(session, "execute", None)):
        raise FlowInventoryError("The configured SQL repository has no usable session.")
    has_flow_table = inspect(session.connection()).has_table(
        "logical_flow",
        schema="core",
    )
    if has_flow_table:
        from mcp_sdd.api.flow_admin_tools import read_project_reconciliation_snapshot

        state = read_project_reconciliation_snapshot(session, project_id)
    else:
        from mcp_sdd.db.models.core import Change
        from mcp_sdd.db.models.spec import Requirement

        changes = session.execute(
            select(Change)
            .where(Change.project_id == project_id)
            .order_by(Change.change_id)
        ).scalars().all()
        requirements = session.execute(
            select(Requirement)
            .where(Requirement.project_id == project_id)
            .order_by(Requirement.requirement_id)
        ).scalars().all()
        state = {
            "project_id": str(project_id),
            "registered_canonical_change_id": None,
            "changes": [
                {
                    "id": str(change.change_id),
                    "change_id": str(change.change_id),
                    "project_id": str(change.project_id),
                    "change_key": change.change_key,
                    "status": change.status,
                    "created_at": change.created_at.isoformat(),
                }
                for change in changes
            ],
            "requirements": [
                {
                    "id": str(requirement.requirement_id),
                    "requirement_id": str(requirement.requirement_id),
                    "project_id": str(requirement.project_id),
                    "change_id": str(requirement.change_id),
                    "key": requirement.requirement_key,
                    "requirement_key": requirement.requirement_key,
                    "old_key": requirement.requirement_key,
                }
                for requirement in requirements
            ],
            "flows": [],
            "aliases": [],
            "references": [],
            "artifacts": [],
        }
    from mcp_sdd.domain.flow_reconciliation import plan_reconciliation

    return state, plan_reconciliation(state)


def _optional_uuid(value: object, field_name: str) -> UUID | None:
    if value is None or value == "":
        return None
    return _parse_uuid(value, field_name)


def _parse_uuid(value: object, field_name: str) -> UUID:
    if isinstance(value, UUID):
        return value
    if isinstance(value, str):
        try:
            return UUID(value)
        except ValueError as error:
            raise _InventoryInputError(
                "INVALID_PROJECT_LOCATOR" if field_name == "project_id" else "INVALID_TOOL_INPUT",
                f"{field_name} must be a valid UUID when provided.",
                (field_name,),
                "resolve_project" if field_name == "project_id" else "list_changes",
            ) from error
    raise _InventoryInputError(
        "INVALID_PROJECT_LOCATOR" if field_name == "project_id" else "INVALID_TOOL_INPUT",
        f"{field_name} must be a UUID string when provided.",
        (field_name,),
        "resolve_project" if field_name == "project_id" else "list_changes",
    )


def _change_id_matches(change: Mapping[str, object], expected: UUID) -> bool:
    value = change.get("change_id", change.get("id"))
    if value is None:
        return False
    try:
        return UUID(str(value)) == expected
    except (TypeError, ValueError, AttributeError):
        return False


def _json_mapping(value: Mapping[str, object]) -> Mapping[str, object]:
    return {
        str(key): _json_value(item)
        for key, item in value.items()
    }


def _json_value(value: object) -> object:
    if isinstance(value, UUID):
        return str(value)
    if hasattr(value, "isoformat") and callable(value.isoformat):
        return value.isoformat()
    if isinstance(value, Mapping):
        return _json_mapping(value)
    if isinstance(value, Sequence) and not isinstance(value, (str, bytes, bytearray)):
        return [_json_value(item) for item in value]
    return value


class _InventoryInputError(ValueError):
    def __init__(
        self,
        code: str,
        message: str,
        blockers: Sequence[str] = (),
        next_tool: str | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.blockers = tuple(blockers)
        self.next_tool = next_tool


__all__ = ["FLOW_INVENTORY_TOOL", "FlowInventoryResponse", "get_sdd_flow_inventory"]
