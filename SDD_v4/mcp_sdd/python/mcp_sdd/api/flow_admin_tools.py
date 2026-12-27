"""Explicit, host-authorized flow reconciliation entry points.

This module intentionally has no MCP registration and imports only the standard
library at import time. Persistence dependencies are loaded only for SQL sessions.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Mapping
from copy import deepcopy
from dataclasses import dataclass
from typing import Any


FLOW_RECONCILIATION_PERMISSION = "project:flow_reconcile"
FLOW_RECONCILIATION_TOOL = "reconcile_project_flows"


@dataclass(frozen=True)
class FlowAdminAuthorization:
    """Trusted capability supplied by the host, never by an MCP payload."""

    project_id: object
    principal_id: str
    permissions: frozenset[str]


class _ReconciliationRejected(Exception):
    def __init__(
        self,
        code: str,
        message: str,
        *,
        blockers: list[dict[str, object]] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.blockers = blockers or []


class _InjectedWriteFailure(Exception):
    pass


@dataclass(frozen=True)
class _SQLReconciliationSnapshot:
    state: dict[str, object]
    changes: list[Any]
    flows: list[Any]
    association_by_change: dict[object, Any]
    requirements: list[Any]
    aliases: list[Any]


def reconcile_project(
    state: object,
    *,
    project_id: object | None = None,
    authorization: object = None,
    snapshot_digest: str | None = None,
    idempotency_key: str | None = None,
    fail_after_write: int | None = None,
) -> dict[str, object]:
    """Reconcile one project in a mapping or an injected SQLAlchemy session.

    Mapping mode is a deterministic, transactional local-state adapter for tests
    and offline planning. SQL mode requires a host capability and an injected
    session; this function never discovers credentials or opens a database.
    """

    if fail_after_write is not None and (
        isinstance(fail_after_write, bool)
        or not isinstance(fail_after_write, int)
        or fail_after_write < 1
    ):
        return _failure(
            "INVALID_TOOL_INPUT",
            "fail_after_write must be a positive integer when supplied.",
            project_id=project_id,
        )

    if isinstance(state, Mapping):
        if not isinstance(state, dict):
            return _failure(
                "INVALID_RECONCILIATION_STATE",
                "The mapping adapter requires a mutable project-state dictionary.",
                project_id=project_id,
            )
        state_project_id = state.get("project_id")
        requested_project_id = state_project_id if project_id is None else project_id
        try:
            _require_authorized_scope(authorization, requested_project_id, sql=False)
        except _ReconciliationRejected as error:
            blockers = None
            if (
                error.code == "ADMIN_PERMISSION_REQUIRED"
                and isinstance(authorization, Mapping)
                and state_project_id is not None
                and str(requested_project_id) == str(state_project_id)
                and str(authorization.get("project_id")) == str(state_project_id)
                and isinstance(snapshot_digest, str)
            ):
                # Diagnostic only: this describes caller-supplied local data.
                from mcp_sdd.domain.flow_reconciliation import plan_reconciliation

                plan = plan_reconciliation(state)
                if plan.get("snapshot_digest") == snapshot_digest:
                    blockers = plan["blockers"]
            return _failure(
                error.code,
                str(error),
                project_id=requested_project_id,
                blockers=blockers,
            )
        if str(requested_project_id) != str(state_project_id):
            return _failure(
                "ADMIN_SCOPE_FORBIDDEN",
                "The requested project does not match the supplied project state.",
                project_id=requested_project_id,
            )
        return _reconcile_mapping(
            state,
            requested_project_id,
            snapshot_digest,
            idempotency_key,
            fail_after_write,
        )

    if state is None or not callable(getattr(state, "execute", None)):
        return _failure(
            "INVALID_RECONCILIATION_STATE",
            "state must be a project mapping or an injected SQLAlchemy session.",
            project_id=project_id,
        )
    requested_project_id = project_id
    if requested_project_id is None and isinstance(authorization, FlowAdminAuthorization):
        requested_project_id = authorization.project_id
    try:
        _require_authorized_scope(authorization, requested_project_id, sql=True)
    except _ReconciliationRejected as error:
        return _failure(error.code, str(error), project_id=requested_project_id)
    if not isinstance(snapshot_digest, str) or not isinstance(idempotency_key, str):
        return _failure(
            "INVALID_TOOL_INPUT",
            "snapshot_digest and idempotency_key are required.",
            project_id=requested_project_id,
        )
    if not idempotency_key.strip():
        return _failure(
            "INVALID_TOOL_INPUT",
            "A non-empty idempotency_key is required.",
            project_id=requested_project_id,
        )
    if (
        len(snapshot_digest) != 64
        or any(character not in "0123456789abcdef" for character in snapshot_digest)
    ):
        return _failure(
            "INVALID_TOOL_INPUT",
            "snapshot_digest must be a lowercase SHA-256 digest.",
            project_id=requested_project_id,
        )
    try:
        from uuid import UUID

        requested_project_id = (
            requested_project_id
            if isinstance(requested_project_id, UUID)
            else UUID(str(requested_project_id))
        )
    except (TypeError, ValueError):
        return _failure(
            "INVALID_TOOL_INPUT",
            "project_id must be a valid UUID for SQL persistence.",
            project_id=requested_project_id,
        )
    return _reconcile_sql_session(
        state,
        requested_project_id,
        snapshot_digest,
        idempotency_key,
        fail_after_write,
    )


def read_project_reconciliation_snapshot(
    session: object,
    project_id: object,
) -> dict[str, object]:
    """Read project reconciliation inputs without locking or mutating persisted data.

    Inventory callers can pass the returned state to ``plan_reconciliation`` to
    share the exact digest used by the authorized reconciliation operation.
    """

    if session is None or not callable(getattr(session, "execute", None)):
        raise TypeError("session must be an injected SQLAlchemy session.")
    from sqlalchemy import select
    from uuid import UUID

    try:
        normalized_project_id = (
            project_id if isinstance(project_id, UUID) else UUID(str(project_id))
        )
    except (TypeError, ValueError) as error:
        raise ValueError("project_id must be a valid UUID.") from error
    snapshot = _read_sql_snapshot(
        session,
        normalized_project_id,
        select,
        lock=False,
    )
    return deepcopy(snapshot.state)


def _reconcile_mapping(
    state: Mapping[str, object],
    project_id: object,
    supplied_digest: str | None,
    idempotency_key: str | None,
    fail_after_write: int | None,
) -> dict[str, object]:
    from mcp_sdd.domain.flow_reconciliation import plan_reconciliation

    if not isinstance(idempotency_key, str) or not idempotency_key.strip():
        return _failure(
            "INVALID_TOOL_INPUT",
            "A non-empty idempotency_key is required.",
            project_id=project_id,
        )

    payload_hash = _payload_hash(project_id, supplied_digest)
    records = state.get("_idempotency_records", state.get("idempotency_records"))
    if isinstance(records, Mapping):
        saved = records.get(idempotency_key)
        if isinstance(saved, Mapping):
            if saved.get("payload_hash") != payload_hash:
                return _failure(
                    "IDEMPOTENCY_CONFLICT",
                    "The idempotency key was already used with a different request.",
                    project_id=project_id,
                )
            response = saved.get("response")
            if isinstance(response, Mapping):
                return deepcopy(dict(response))

    plan = plan_reconciliation(state)
    current_digest = plan["snapshot_digest"]
    if not isinstance(supplied_digest, str) or supplied_digest != current_digest:
        return _failure(
            "STALE_SNAPSHOT",
            "The project changed after inventory; refresh it and submit a new digest.",
            project_id=project_id,
        )
    blockers = plan["blockers"]
    if isinstance(blockers, list) and blockers:
        return _failure(
            "FLOW_RECONCILIATION_BLOCKED",
            "Reconciliation was blocked; no project data was changed.",
            project_id=project_id,
            blockers=blockers,
        )
    if not plan.get("has_changes"):
        return _success_result(state, project_id, plan)

    before = deepcopy(dict(state))
    try:
        writes = 0
        changes = state.get("changes")
        if isinstance(changes, list):
            canonical_id = plan.get("canonical_change_id")
            flow_id = plan.get("flows", [{}])[0].get("flow_id") if plan.get("flows") else None
            for entry in changes:
                if not isinstance(entry, dict):
                    continue
                if entry.get("flow_id") != flow_id:
                    entry["flow_id"] = flow_id
                    writes += 1
                    _maybe_fail_after_write(fail_after_write, writes)
            if (
                canonical_id is not None
                and state.get("registered_canonical_change_id") != canonical_id
            ):
                state["registered_canonical_change_id"] = canonical_id  # type: ignore[index]
                writes += 1
                _maybe_fail_after_write(fail_after_write, writes)
            if canonical_id is not None and flow_id is not None:
                if state.get("registered_flow_id") != flow_id:
                    state["registered_flow_id"] = flow_id  # type: ignore[index]
                    writes += 1
                    _maybe_fail_after_write(fail_after_write, writes)
                if state.get("flow_count") != 1:
                    state["flow_count"] = 1  # type: ignore[index]
                    writes += 1
                    _maybe_fail_after_write(fail_after_write, writes)

        flow_writes = _apply_mapping_flows(state, plan)
        if flow_writes:
            writes += flow_writes
            _maybe_fail_after_write(fail_after_write, writes)

        _apply_mapping_aliases(state, plan)
        if plan.get("aliases"):
            writes += len(plan["aliases"])  # type: ignore[arg-type]
            _maybe_fail_after_write(fail_after_write, writes)

        repaired = plan.get("repaired_references", [])
        if isinstance(repaired, list) and repaired:
            references = state.get("references")
            if not isinstance(references, (list, tuple)):
                raise TypeError("Reference repairs require a mutable references sequence.")
            history = state.get("history")
            if history is None:
                history = []
                state["history"] = history  # type: ignore[index]
                writes += 1
                _maybe_fail_after_write(fail_after_write, writes)
            elif not isinstance(history, list):
                raise TypeError("Reference repair history must be a list.")

            for item in repaired:
                if not isinstance(item, Mapping):
                    continue
                reference_id = item.get("reference_id")
                destination_change_id = item.get("destination_change_id")
                reference = next(
                    (
                        entry for entry in references
                        if isinstance(entry, dict)
                        and any(
                            entry.get(key) is not None
                            and str(entry[key]) == str(reference_id)
                            for key in ("id", "reference_id", "artifact_id")
                        )
                    ),
                    None,
                )
                if reference is None:
                    raise ValueError(
                        "A planned reference repair has no matching reference entry."
                    )
                if reference.get("target_change_id") != destination_change_id:
                    reference["target_change_id"] = destination_change_id
                    writes += 1
                    _maybe_fail_after_write(fail_after_write, writes)

                already_recorded = any(
                    isinstance(entry, Mapping)
                    and entry.get("kind") == "reference_repair"
                    and str(entry.get("reference_id")) == str(reference_id)
                    and str(entry.get("destination_change_id"))
                    == str(destination_change_id)
                    for entry in history
                )
                if not already_recorded:
                    history.append({
                        "kind": "reference_repair",
                        "reference_id": reference_id,
                        "destination_change_id": destination_change_id,
                    })
                    writes += 1
                    _maybe_fail_after_write(fail_after_write, writes)

        result = _success_result(state, project_id, plan)
        state_records = state.get("_idempotency_records")
        if not isinstance(state_records, dict):
            state_records = {}
            state["_idempotency_records"] = state_records  # type: ignore[index]
        state_records[idempotency_key] = {
            "payload_hash": payload_hash,
            "response": deepcopy(result),
        }
        return result
    except _InjectedWriteFailure:
        _restore_mapping(state, before)
        return _failure(
            "RECONCILIATION_ROLLED_BACK",
            "The injected write failure rolled back all reconciliation changes.",
            project_id=project_id,
        )
    except Exception:
        _restore_mapping(state, before)
        raise


def _apply_mapping_aliases(
    state: Mapping[str, object],
    plan: Mapping[str, object],
) -> None:
    planned = plan.get("aliases")
    if not isinstance(planned, list) or not planned:
        return
    aliases = state.get("aliases")
    if not isinstance(aliases, list):
        aliases = []
        state["aliases"] = aliases  # type: ignore[index]
    existing = {
        (
            str(item.get("requirement_id", item.get("artifact_id", ""))),
            str(item.get("old_key", item.get("original_key", ""))),
        ): item
        for item in aliases
        if isinstance(item, dict)
    }
    history = state.get("history")
    for item in planned:
        if not isinstance(item, Mapping):
            continue
        requirement_id = str(item.get("requirement_id", ""))
        old_key = str(item.get("old_key", ""))
        existing_alias = existing.get((requirement_id, old_key))
        if existing_alias is not None:
            previous_effective = existing_alias.get("effective_key")
            next_effective = item.get("effective_key")
            if previous_effective != next_effective:
                if history is None:
                    history = []
                    state["history"] = history  # type: ignore[index]
                elif not isinstance(history, list):
                    raise TypeError("Alias repair history must be a list.")
                history.append({
                    "kind": "requirement_key_alias_repair",
                    "requirement_id": requirement_id,
                    "old_key": old_key,
                    "previous_effective_key": previous_effective,
                    "effective_key": next_effective,
                })
            existing_alias["effective_key"] = item.get("effective_key")
            continue
        new_alias = dict(item)
        aliases.append(new_alias)
        existing[(requirement_id, old_key)] = new_alias


def _apply_mapping_flows(
    state: Mapping[str, object],
    plan: Mapping[str, object],
) -> int:
    if "flows" not in state:
        return 0
    planned_flows = plan.get("flows")
    if not isinstance(planned_flows, list) or not planned_flows:
        return 0
    flow_id = planned_flows[0].get("flow_id")
    canonical_id = plan.get("canonical_change_id")
    if flow_id is None or canonical_id is None:
        return 0
    flow_records = state.get("flows")
    if not isinstance(flow_records, (list, tuple)):
        raise TypeError("Flow consolidation requires a mutable flow sequence.")

    kept: dict[str, object] | None = None
    archived: list[dict[str, object]] = []
    writes = 0
    for entry in flow_records:
        if not isinstance(entry, dict):
            raise TypeError("Flow records must be mutable mappings.")
        entry_id = entry.get("flow_id", entry.get("id"))
        if str(entry_id) == str(flow_id) and kept is None:
            kept = entry
        else:
            archived.append(deepcopy(entry))

    if kept is None:
        kept = {"flow_id": flow_id}
        writes += 1
    if kept.get("canonical_change_id") != canonical_id:
        kept["canonical_change_id"] = canonical_id
        writes += 1
    if isinstance(state, dict):
        state["flows"] = [kept]
    if archived:
        history = state.get("history")
        if history is None:
            history = []
            state["history"] = history  # type: ignore[index]
        elif not isinstance(history, list):
            raise TypeError("Flow consolidation history must be a list.")
        history.extend({
            "kind": "flow_root_consolidation",
            "source_flow": entry,
            "destination_flow_id": flow_id,
            "canonical_change_id": canonical_id,
        } for entry in archived)
        writes += len(archived)
    if flow_records != [kept]:
        writes += 1
    return writes


def _success_result(
    state: Mapping[str, object],
    project_id: object,
    plan: Mapping[str, object],
) -> dict[str, object]:
    artifact_ids: set[str] = set()
    artifacts = state.get("artifacts", ())
    if isinstance(artifacts, (list, tuple)):
        artifact_ids.update(
            str(item.get("id", item.get("artifact_id")))
            for item in artifacts
            if isinstance(item, Mapping)
            and item.get("id", item.get("artifact_id")) is not None
        )
    requirements = state.get("requirements", ())
    if isinstance(requirements, (list, tuple)):
        artifact_ids.update(
            str(item.get("id", item.get("requirement_id", item.get("artifact_id"))))
            for item in requirements
            if isinstance(item, Mapping)
            and item.get("id", item.get("requirement_id", item.get("artifact_id"))) is not None
        )
    references = state.get("references", ())
    if isinstance(references, (list, tuple)):
        for reference in references:
            if not isinstance(reference, Mapping):
                continue
            for key in ("id", "reference_id", "source_id", "target_id"):
                if reference.get(key) is not None:
                    artifact_ids.add(str(reference[key]))
    changes = state.get("changes", ())
    change_ids = sorted({
        str(item.get("id", item.get("change_id")))
        for item in changes
        if isinstance(item, Mapping)
        and item.get("id", item.get("change_id")) is not None
    }) if isinstance(changes, (list, tuple)) else []
    aliases = plan.get("aliases", [])
    repaired = plan.get("repaired_references", [])
    return {
        "ok": True,
        "project_id": str(project_id),
        "canonical_change_id": plan.get("canonical_change_id"),
        "flow_id": (
            plan["flows"][0].get("flow_id")
            if isinstance(plan.get("flows"), list) and plan["flows"]
            else None
        ),
        "changed": bool(plan.get("has_changes")),
        "independent_write_rejected": True,
        "traceable_artifact_ids": sorted(artifact_ids),
        "accessible_change_ids": change_ids,
        "repaired_references": deepcopy(repaired),
        "aliases": deepcopy(aliases),
        "plan": deepcopy(dict(plan)),
    }


def _require_authorized_scope(
    authorization: object,
    project_id: object,
    *,
    sql: bool,
) -> None:
    if project_id is None:
        raise _ReconciliationRejected(
            "ADMIN_AUTHORIZATION_REQUIRED",
            "A project-scoped host authorization is required.",
        )
    if sql:
        if not isinstance(authorization, FlowAdminAuthorization):
            raise _ReconciliationRejected(
                "ADMIN_AUTHORIZATION_REQUIRED",
                "SQL writes require a trusted host FlowAdminAuthorization.",
            )
        authorized_project = authorization.project_id
        permission_value = authorization.permissions
        permissions = (
            frozenset(permission_value)
            if isinstance(permission_value, (set, frozenset, tuple, list))
            and all(isinstance(item, str) for item in permission_value)
            else frozenset()
        )
        if (
            not isinstance(authorization.principal_id, str)
            or not authorization.principal_id.strip()
        ):
            raise _ReconciliationRejected(
                "ADMIN_AUTHORIZATION_REQUIRED",
                "A trusted host principal is required for the administrative operation.",
            )
    elif isinstance(authorization, Mapping):
        authorized_project = authorization.get("project_id")
        permission_value = authorization.get("permissions")
        permissions = (
            frozenset(permission_value)
            if isinstance(permission_value, (set, frozenset, tuple, list))
            and all(isinstance(item, str) for item in permission_value)
            else frozenset()
        )
    elif isinstance(authorization, FlowAdminAuthorization):
        authorized_project = authorization.project_id
        permission_value = authorization.permissions
        permissions = (
            frozenset(permission_value)
            if isinstance(permission_value, (set, frozenset, tuple, list))
            and all(isinstance(item, str) for item in permission_value)
            else frozenset()
        )
    else:
        raise _ReconciliationRejected(
            "ADMIN_AUTHORIZATION_REQUIRED",
            "A project-scoped host authorization is required.",
        )
    if str(authorized_project) != str(project_id):
        raise _ReconciliationRejected(
            "ADMIN_SCOPE_FORBIDDEN",
            "Authorization is scoped to a different project.",
        )
    has_local_reconciliation_scope = (
        not sql
        and isinstance(authorization, Mapping)
        and authorization.get("scope") == "flow:reconcile"
    )
    if (
        FLOW_RECONCILIATION_PERMISSION not in permissions
        and not has_local_reconciliation_scope
    ):
        raise _ReconciliationRejected(
            "ADMIN_PERMISSION_REQUIRED",
            "Authorization lacks project:flow_reconcile.",
        )


def _payload_hash(project_id: object, digest: object) -> str:
    encoded = json.dumps(
        {"project_id": str(project_id), "snapshot_digest": digest},
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def _maybe_fail_after_write(limit: int | None, writes: int) -> None:
    if limit is not None and writes >= limit:
        raise _InjectedWriteFailure()


def _restore_mapping(state: Mapping[str, object], before: Mapping[str, object]) -> None:
    if not isinstance(state, dict):
        return
    state.clear()
    state.update(deepcopy(dict(before)))


def _failure(
    code: str,
    message: str,
    *,
    project_id: object = None,
    blockers: object = None,
) -> dict[str, object]:
    result: dict[str, object] = {
        "ok": False,
        "project_id": None if project_id is None else str(project_id),
        "error_code": code,
        "message": message,
    }
    if blockers is not None:
        result["blockers"] = deepcopy(blockers)
    return result


def _reconcile_sql_session(
    session: object,
    project_id: object,
    digest: str,
    idempotency_key: str,
    fail_after_write: int | None,
) -> dict[str, object]:
    from sqlalchemy import select
    from sqlalchemy.exc import SQLAlchemyError

    try:
        transaction = (
            session.begin_nested()
            if session.in_transaction()
            else session.begin()
        )
        with transaction:
            return _run_sql_reconciliation(
                session,
                project_id,
                digest,
                idempotency_key,
                fail_after_write,
                select,
            )
    except SQLAlchemyError as error:
        return _failure(
            "PERSISTENCE_FAILURE",
            "SQLAlchemy reconciliation failed and was rolled back "
            f"({type(error).__name__}).",
            project_id=project_id,
        )
    except _ReconciliationRejected as error:
        return _failure(
            error.code,
            str(error),
            project_id=project_id,
            blockers=error.blockers or None,
        )
    except _InjectedWriteFailure:
        return _failure(
            "RECONCILIATION_ROLLED_BACK",
            "The injected write failure rolled back all reconciliation changes.",
            project_id=project_id,
        )
    except Exception:
        raise


def _run_sql_reconciliation(
    session: Any,
    project_id: object,
    digest: str,
    idempotency_key: str,
    fail_after_write: int | None,
    select: Any,
) -> dict[str, object]:
    from mcp_sdd.db.models.core import Artifact, IdempotencyRecord, Project
    from mcp_sdd.db.models.single_flow import (
        EffectiveFlowKey,
        LogicalFlow,
        LogicalFlowAlias,
        LogicalFlowAssociation,
        LogicalFlowHistory,
    )
    from mcp_sdd.domain.flow_reconciliation import plan_reconciliation

    project_statement = (
        select(Project)
        .where(Project.project_id == project_id)
        .with_for_update()
    )
    project = session.execute(project_statement).scalar_one_or_none()
    if project is None:
        raise _ReconciliationRejected("PROJECT_NOT_FOUND", "Project does not exist.")

    existing_record = session.execute(
        select(IdempotencyRecord).where(
            IdempotencyRecord.project_id == project_id,
            IdempotencyRecord.tool_name == FLOW_RECONCILIATION_TOOL,
            IdempotencyRecord.idempotency_key == idempotency_key,
        ).with_for_update()
    ).scalar_one_or_none()
    request_hash = _payload_hash(project_id, digest)
    if existing_record is not None:
        if existing_record.payload_hash != request_hash:
            raise _ReconciliationRejected(
                "IDEMPOTENCY_CONFLICT",
                "The idempotency key was already used with a different request.",
            )
        return deepcopy(existing_record.response_envelope)

    loaded = _read_sql_snapshot(session, project_id, select, lock=True)
    state = loaded.state
    changes = loaded.changes
    flows = loaded.flows
    association_by_change = loaded.association_by_change
    requirements = loaded.requirements
    aliases = loaded.aliases
    flow_by_id = {row.flow_id: row for row in flows}
    plan = plan_reconciliation(state)
    if plan["snapshot_digest"] != digest:
        raise _ReconciliationRejected(
            "STALE_SNAPSHOT",
            "The project changed after inventory; refresh it and submit a new digest.",
        )
    blockers = plan.get("blockers")
    if isinstance(blockers, list) and blockers:
        raise _ReconciliationRejected(
            "FLOW_RECONCILIATION_BLOCKED",
            "Reconciliation was blocked; no project data was changed.",
            blockers=blockers,
        )

    canonical_id = plan.get("canonical_change_id")
    flow_info = plan.get("flows", [])
    flow_id = flow_info[0].get("flow_id") if isinstance(flow_info, list) and flow_info else None
    associated_change_ids: list[Any] = []
    if canonical_id is not None and flow_id is not None:
        canonical_uuid = _as_uuid(canonical_id)
        flow_uuid = _as_uuid(flow_id)
        flow = flow_by_id.get(flow_uuid)
        if flow is None:
            flow = LogicalFlow(
                project_id=project_id,
                flow_id=flow_uuid,
                canonical_change_id=canonical_uuid,
            )
            session.add(flow)
            session.flush()
            flow_by_id[flow_uuid] = flow
        for change in changes:
            existing = association_by_change.get(change.change_id)
            if existing is None:
                session.add(LogicalFlowAssociation(
                    project_id=project_id,
                    change_id=change.change_id,
                    flow_id=flow_uuid,
                ))
                associated_change_ids.append(change.change_id)
            elif existing.flow_id != flow_uuid:
                existing.flow_id = flow_uuid
                associated_change_ids.append(change.change_id)

        for associated_change_id in associated_change_ids:
            identity = str(associated_change_id)
            session.add(LogicalFlowHistory(
                project_id=project_id,
                source_change_id=associated_change_id,
                destination_change_id=canonical_uuid,
                identifier_map={identity: identity},
            ))

        session.flush()
        for redundant_flow in flows:
            if redundant_flow.flow_id == flow_uuid:
                continue
            session.add(LogicalFlowHistory(
                project_id=project_id,
                source_change_id=redundant_flow.canonical_change_id,
                destination_change_id=canonical_uuid,
                identifier_map={str(redundant_flow.flow_id): str(flow_uuid)},
            ))
            session.delete(redundant_flow)
        if flows and any(row.flow_id != flow_uuid for row in flows):
            session.flush()
        flow.canonical_change_id = canonical_uuid

    planned_aliases = plan.get("aliases", [])
    if isinstance(planned_aliases, list):
        planned_aliases = deepcopy(planned_aliases)
        requirements_by_id = {str(item.requirement_id): item for item in requirements}

        for item in planned_aliases:
            if not isinstance(item, Mapping):
                continue
            try:
                requirement_uuid = _as_uuid(item.get("requirement_id"))
            except (TypeError, ValueError, AttributeError) as error:
                raise _ReconciliationRejected(
                    "ALIAS_ARTIFACT_CONFLICT",
                    "A planned alias has an invalid requirement UUID.",
                ) from error
            requirement_id = str(requirement_uuid)
            requirement = requirements_by_id.get(requirement_id)
            if requirement is None:
                raise _ReconciliationRejected(
                    "ALIAS_SOURCE_MISSING",
                    "A planned alias has no matching requirement in the authorized project.",
                )
            artifact = session.execute(
                select(Artifact)
                .where(Artifact.artifact_id == requirement_uuid)
                .with_for_update()
            ).scalar_one_or_none()
            if artifact is None:
                artifact_key = f"requirement:{requirement_uuid}"
                conflicting_key = session.execute(
                    select(Artifact)
                    .where(
                        Artifact.project_id == project_id,
                        Artifact.artifact_key == artifact_key,
                    )
                    .with_for_update()
                ).scalar_one_or_none()
                if conflicting_key is not None:
                    raise _ReconciliationRejected(
                        "ALIAS_ARTIFACT_CONFLICT",
                        "The technical requirement artifact key is already owned by another artifact.",
                    )
                artifact = Artifact(
                    artifact_id=requirement_uuid,
                    project_id=project_id,
                    artifact_key=artifact_key,
                    artifact_type="requirement",
                    status="active",
                )
                session.add(artifact)
                session.flush()
            elif artifact.project_id != project_id or artifact.artifact_type != "requirement":
                raise _ReconciliationRejected(
                    "ALIAS_ARTIFACT_CONFLICT",
                    "The requirement UUID is already owned by a different project artifact.",
                )
            effective_key = str(item.get("effective_key", ""))
            existing_key = session.get(EffectiveFlowKey, (project_id, effective_key))
            if existing_key is None:
                session.add(EffectiveFlowKey(
                    project_id=project_id,
                    effective_key=effective_key,
                ))
                session.flush()
            alias_exists = session.execute(
                select(LogicalFlowAlias).where(
                    LogicalFlowAlias.project_id == project_id,
                    LogicalFlowAlias.change_id == requirement.change_id,
                    LogicalFlowAlias.original_key == item.get("old_key"),
                    LogicalFlowAlias.artifact_id == artifact.artifact_id,
                )
            ).scalar_one_or_none()
            if alias_exists is None:
                session.add(LogicalFlowAlias(
                    project_id=project_id,
                    change_id=requirement.change_id,
                    original_key=str(item.get("old_key", "")),
                    artifact_id=artifact.artifact_id,
                    effective_key=effective_key,
                ))
            elif alias_exists.effective_key != effective_key:
                if canonical_uuid is None:
                    raise _ReconciliationRejected(
                        "ALIAS_CANONICAL_MISSING",
                        "A changed alias requires a canonical change for lineage.",
                    )
                session.add(LogicalFlowHistory(
                    project_id=project_id,
                    source_change_id=requirement.change_id,
                    destination_change_id=canonical_uuid,
                    identifier_map={alias_exists.effective_key: effective_key},
                ))
                alias_exists.effective_key = effective_key

    for repair in plan.get("repaired_references", []):
        if not isinstance(repair, Mapping):
            continue
        source_id = repair.get("source_change_id")
        destination_id = repair.get("destination_change_id")
        if source_id is None or destination_id is None:
            raise _ReconciliationRejected(
                "REFERENCE_REPAIR_UNSUPPORTED",
                "A reference repair lacks source lineage and cannot be persisted safely.",
            )
        session.add(LogicalFlowHistory(
            project_id=project_id,
            source_change_id=_as_uuid(source_id),
            destination_change_id=_as_uuid(destination_id),
            identifier_map={
                str(repair.get("reference_id")): str(repair.get("reference_id"))
            },
        ))

    if plan.get("has_changes"):
        session.flush()
        _maybe_fail_after_write(fail_after_write, 1)

    traceable_artifact_ids = {str(item.requirement_id) for item in requirements}
    persisted_artifacts = state.get("artifacts")
    if isinstance(persisted_artifacts, list):
        traceable_artifact_ids.update(
            str(item["id"])
            for item in persisted_artifacts
            if isinstance(item, Mapping) and item.get("id") is not None
        )
    traceability_relations = state.get("traceability_relations")
    if isinstance(traceability_relations, list):
        traceable_artifact_ids.update(
            str(endpoint_id)
            for relation in traceability_relations
            if isinstance(relation, Mapping)
            for endpoint_id in (
                relation.get("source_artifact_id"),
                relation.get("target_artifact_id"),
            )
            if endpoint_id is not None
        )
    response = {
        "ok": True,
        "project_id": str(project_id),
        "canonical_change_id": canonical_id,
        "flow_id": flow_id,
        "changed": bool(plan.get("has_changes")),
        "independent_write_rejected": True,
        "traceable_artifact_ids": sorted(traceable_artifact_ids),
        "accessible_change_ids": sorted(str(item.change_id) for item in changes),
        "repaired_references": deepcopy(plan.get("repaired_references", [])),
        "aliases": deepcopy(planned_aliases),
        "plan": deepcopy(plan),
    }
    session.add(IdempotencyRecord(
        project_id=project_id,
        tool_name=FLOW_RECONCILIATION_TOOL,
        idempotency_key=idempotency_key,
        payload_hash=request_hash,
        payload_json={"project_id": str(project_id), "snapshot_digest": digest},
        response_envelope=response,
    ))
    session.flush()
    return response


def _read_sql_snapshot(
    session: Any,
    project_id: object,
    select: Any,
    *,
    lock: bool,
) -> _SQLReconciliationSnapshot:
    from mcp_sdd.db.models.core import Artifact, Change, Project, Relation
    from mcp_sdd.db.models.execution import ExecutionRun
    from mcp_sdd.db.models.single_flow import (
        EffectiveFlowKey,
        LogicalFlow,
        LogicalFlowAlias,
        LogicalFlowAssociation,
    )
    from mcp_sdd.db.models.spec import Requirement

    def statement(query: Any) -> Any:
        return query.with_for_update() if lock else query

    project = session.execute(
        statement(select(Project).where(Project.project_id == project_id))
    ).scalar_one_or_none()
    if project is None:
        raise _ReconciliationRejected("PROJECT_NOT_FOUND", "Project does not exist.")

    changes = session.execute(statement(
        select(Change)
        .where(Change.project_id == project_id)
        .order_by(Change.change_id)
    )).scalars().all()
    flows = session.execute(statement(
        select(LogicalFlow)
        .where(LogicalFlow.project_id == project_id)
        .order_by(LogicalFlow.flow_id)
    )).scalars().all()
    associations = session.execute(statement(
        select(LogicalFlowAssociation)
        .where(LogicalFlowAssociation.project_id == project_id)
        .order_by(LogicalFlowAssociation.change_id)
    )).scalars().all()
    association_by_change = {row.change_id: row for row in associations}
    changes_by_id = {change.change_id: change for change in changes}
    eligible_flows = [
        row
        for row in flows
        if row.canonical_change_id in changes_by_id
        and changes_by_id[row.canonical_change_id].status in {"active", "blocked", "draft"}
    ]
    priority = {"active": 0, "blocked": 1, "draft": 2}
    canonical_flow = (
        min(
            eligible_flows,
            key=lambda row: (
                priority[changes_by_id[row.canonical_change_id].status],
                changes_by_id[row.canonical_change_id].created_at,
                str(row.canonical_change_id),
                str(row.flow_id),
            ),
        )
        if eligible_flows
        else min(flows, key=lambda row: str(row.flow_id), default=None)
    )
    requirements = session.execute(statement(
        select(Requirement)
        .where(Requirement.project_id == project_id)
        .order_by(Requirement.requirement_id)
    )).scalars().all()
    aliases = session.execute(statement(
        select(LogicalFlowAlias)
        .where(LogicalFlowAlias.project_id == project_id)
        .order_by(LogicalFlowAlias.alias_id)
    )).scalars().all()
    effective_keys = session.execute(
        select(EffectiveFlowKey.effective_key)
        .where(EffectiveFlowKey.project_id == project_id)
        .order_by(EffectiveFlowKey.effective_key)
    ).scalars().all()
    running_change_ids = set(session.execute(statement(
        select(ExecutionRun.change_id)
        .where(
            ExecutionRun.project_id == project_id,
            ExecutionRun.status == "running",
        )
    )).scalars().all())
    relations = session.execute(statement(
        select(Relation)
        .where(Relation.project_id == project_id)
        .order_by(Relation.relation_id)
    )).scalars().all()
    endpoint_ids = {
        endpoint
        for relation in relations
        for endpoint in (relation.source_artifact_id, relation.target_artifact_id)
    }
    project_artifacts = session.execute(statement(
        select(Artifact)
        .where(Artifact.project_id == project_id)
        .order_by(Artifact.artifact_id)
    )).scalars().all()
    endpoint_artifacts = session.execute(
        statement(select(Artifact).where(Artifact.artifact_id.in_(endpoint_ids)))
    ).scalars().all() if endpoint_ids else []
    artifacts_by_id = {
        item.artifact_id: item for item in (*project_artifacts, *endpoint_artifacts)
    }
    external_references: list[dict[str, object]] = []
    for relation in relations:
        source = artifacts_by_id.get(relation.source_artifact_id)
        target = artifacts_by_id.get(relation.target_artifact_id)
        source_is_local = source is not None and source.project_id == project_id
        target_is_local = target is not None and target.project_id == project_id
        if source_is_local and target_is_local:
            continue
        external = source if not source_is_local else target
        external_project_id = str(external.project_id) if external is not None else str(project_id)
        external_artifact_id = (
            str(external.artifact_id)
            if external is not None
            else str(relation.target_artifact_id)
        )
        external_references.append({
            "id": str(relation.relation_id),
            "target_change_id": external_artifact_id,
            "target_project_id": external_project_id,
            "source_id": str(relation.source_artifact_id),
            "target_id": str(relation.target_artifact_id),
        })

    eligible_change_ids = {
        change.change_id
        for change in changes
        if change.status in {"active", "blocked", "draft"}
    }
    represented_canonical_ids = {flow.canonical_change_id for flow in flows}
    unassociated_roots = (
        eligible_change_ids
        - set(association_by_change)
        - represented_canonical_ids
    )
    flow_count = (
        len(flows) + len(unassociated_roots)
        if eligible_change_ids
        else 0
    )
    state: dict[str, object] = {
        "project_id": str(project_id),
        "registered_canonical_change_id": (
            None if canonical_flow is None else str(canonical_flow.canonical_change_id)
        ),
        "registered_flow_id": None if canonical_flow is None else str(canonical_flow.flow_id),
        "flow_count": flow_count,
        "flows": [
            {
                "flow_id": str(flow.flow_id),
                "canonical_change_id": str(flow.canonical_change_id),
                "created_at": flow.created_at.isoformat(),
            }
            for flow in flows
        ],
        "changes": [
            {
                "id": str(change.change_id),
                "project_id": str(change.project_id),
                "status": change.status,
                "created_at": change.created_at.isoformat(),
                "execution_in_progress": change.change_id in running_change_ids,
                "flow_id": (
                    str(association_by_change[change.change_id].flow_id)
                    if change.change_id in association_by_change
                    else None
                ),
            }
            for change in changes
        ],
        "requirements": [
            {
                "id": str(item.requirement_id),
                "project_id": str(item.project_id),
                "change_id": str(item.change_id),
                "key": item.requirement_key,
            }
            for item in requirements
        ],
        "artifacts": [
            {
                "id": str(item.artifact_id),
                "project_id": str(item.project_id),
                "kind": item.artifact_type,
                "status": item.status,
                "current_version": item.current_version,
                "created_at": item.created_at.isoformat(),
            }
            for item in project_artifacts
        ],
        "traceability_relations": [
            {
                "id": str(relation.relation_id),
                "project_id": str(relation.project_id),
                "source_artifact_id": str(relation.source_artifact_id),
                "target_artifact_id": str(relation.target_artifact_id),
                "relation_type": relation.relation_type,
                "status": relation.status,
            }
            for relation in relations
        ],
        "aliases": [
            {
                "requirement_id": str(item.artifact_id),
                "project_id": str(item.project_id),
                "change_id": str(item.change_id),
                "old_key": item.original_key,
                "effective_key": item.effective_key,
            }
            for item in aliases
        ],
        "occupied_keys": list(effective_keys),
        "references": external_references,
    }
    return _SQLReconciliationSnapshot(
        state=state,
        changes=changes,
        flows=flows,
        association_by_change=association_by_change,
        requirements=requirements,
        aliases=aliases,
    )


def _as_uuid(value: object) -> Any:
    from uuid import UUID

    return value if isinstance(value, UUID) else UUID(str(value))
