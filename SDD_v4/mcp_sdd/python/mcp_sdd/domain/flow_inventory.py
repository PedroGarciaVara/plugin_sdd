"""Read-only project flow inventory and deterministic reconciliation preview."""

from __future__ import annotations

import hashlib
import json
from collections.abc import Mapping, Sequence
from copy import deepcopy
from datetime import datetime, timezone
from uuid import UUID

ELIGIBLE_FLOW_STATUSES = frozenset({"active", "blocked", "draft"})
_STATUS_PRIORITY = {"active": 0, "blocked": 1, "draft": 2}


class FlowInventoryError(ValueError):
    """The resolved project's inventory cannot satisfy the public contract."""


def build_flow_inventory(
    *,
    project_id: UUID,
    project_name: str,
    state: Mapping[str, object],
    listed_changes: Sequence[Mapping[str, object]],
    reconciliation_plan: Mapping[str, object] | None = None,
) -> dict[str, object]:
    """Build the public contract without modifying the project snapshot."""

    snapshot = deepcopy(dict(state))
    snapshot_project_id = snapshot.get("project_id")
    if snapshot_project_id is not None and str(snapshot_project_id) != str(project_id):
        raise FlowInventoryError("The flow snapshot does not match the resolved project.")
    snapshot["project_id"] = str(project_id)

    changes_by_id: dict[str, dict[str, object]] = {}
    for change in (
        *_mapping_sequence(snapshot.get("changes")),
        *_mapping_sequence(listed_changes),
    ):
        if not _belongs_to_project(change, snapshot):
            continue
        identifier = _change_id(change)
        if identifier is not None:
            changes_by_id[identifier] = {
                **changes_by_id.get(identifier, {}),
                **dict(change),
            }

    scoped_snapshot = _project_scope_state(snapshot)
    eligible = {
        change_id: change
        for change_id, change in changes_by_id.items()
        if _status(change) in ELIGIBLE_FLOW_STATUSES
        and change.get("canonical_eligible") is not False
    }
    canonical_id = _select_canonical(snapshot, eligible)

    blockers = _public_blockers(
        reconciliation_plan.get("blockers")
        if reconciliation_plan is not None
        else (),
        scoped_snapshot,
    )
    if reconciliation_plan is None:
        renumberings = _preview_renumberings(scoped_snapshot, canonical_id)
        snapshot_digest = _stable_digest(snapshot)
    else:
        renumberings = _plan_renumberings(
            reconciliation_plan.get("renumberings"),
            scoped_snapshot,
        )
        digest = reconciliation_plan.get("snapshot_digest")
        if not isinstance(digest, str) or not digest:
            raise FlowInventoryError("The SQL reconciliation plan has no snapshot digest.")
        snapshot_digest = digest

    if not eligible:
        blockers = [{
            "code": "SIN_FLUJO",
            "message": (
                "Create the first change for this project through the existing "
                "create_change flow; this inventory read does not create it."
            ),
        }]

    grouped: dict[tuple[str, str], list[tuple[str, Mapping[str, object]]]] = {}
    for change_id, change in eligible.items():
        flow_id = change.get("flow_id")
        group_key = ("flow", str(flow_id)) if flow_id is not None else ("change", change_id)
        grouped.setdefault(group_key, []).append((change_id, change))

    flow_groups = []
    for members in grouped.values():
        members.sort(key=lambda item: _flow_order(item[0], item[1]))
        representative = next(
            (item for item in members if item[0] == canonical_id),
            members[0],
        )
        flow_groups.append((representative, members))
    flow_groups.sort(key=lambda group: _flow_order(*group[0]))

    flows = [
        {
            "change_id": UUID(representative_id),
            "change_key": _change_key(representative),
            "status": _status(representative),
            "canonical": representative_id == canonical_id,
        }
        for (representative_id, representative), members in flow_groups
    ]

    return {
        "schema_version": 1,
        "project_name": project_name,
        "classification": (
            "SIN_FLUJO"
            if not flows
            else "FLUJO_UNICO"
            if len(flows) == 1
            else "MULTI_FLUJO"
        ),
        "flow_count": len(flows),
        "canonical_change_id": None if canonical_id is None else UUID(canonical_id),
        "snapshot_digest": snapshot_digest,
        "flows": flows,
        "renumberings": renumberings,
        "blockers": blockers,
    }


def _select_canonical(
    state: Mapping[str, object],
    eligible: Mapping[str, Mapping[str, object]],
) -> str | None:
    if not eligible:
        return None
    registered = state.get("registered_canonical_change_id")
    if registered is not None and str(registered) in eligible:
        candidate = eligible[str(registered)]
        if "canonical" not in candidate or candidate.get("canonical") is True:
            return str(registered)
    return min(eligible.items(), key=lambda item: _flow_order(item[0], item[1]))[0]


def _flow_order(change_id: str, change: Mapping[str, object]) -> tuple[int, datetime, str]:
    created_at = change.get("created_at")
    if isinstance(created_at, datetime):
        created = created_at
    elif isinstance(created_at, str):
        try:
            created = datetime.fromisoformat(created_at.replace("Z", "+00:00"))
        except ValueError:
            created = datetime(1970, 1, 1, tzinfo=timezone.utc)
    else:
        created = datetime(1970, 1, 1, tzinfo=timezone.utc)
    if created.tzinfo is None or created.utcoffset() is None:
        created = created.replace(tzinfo=timezone.utc)
    return (_STATUS_PRIORITY.get(_status(change), 3), created, change_id)


def _preview_renumberings(
    state: Mapping[str, object],
    canonical_id: str | None,
) -> list[dict[str, object]]:
    if canonical_id is None:
        return []

    requirements = [
        entry
        for entry in _mapping_sequence(state.get("requirements"))
        if _belongs_to_project(entry, state)
    ]
    requirements.sort(
        key=lambda item: (
            str(item.get("project_id", state.get("project_id", ""))),
            str(item.get("change_id", "")),
            _identifier(item, "id", "requirement_id", "artifact_id") or "",
        )
    )
    existing_keys = {
        key
        for requirement in requirements
        for key in _requirement_keys(requirement)
    }
    reserved: set[str] = set()
    for requirement in requirements:
        if str(requirement.get("change_id", "")) != canonical_id:
            continue
        requirement_id = _identifier(requirement, "id", "requirement_id", "artifact_id")
        preferred = _preferred_key(requirement)
        if requirement_id is None or not preferred:
            continue
        effective = _available_key(preferred, existing_keys, reserved)
        reserved.add(effective)

    aliases = {
        (
            _identifier(item, "requirement_id", "artifact_id"),
            str(item.get("old_key", item.get("original_key", ""))),
        ): str(item.get("effective_key", ""))
        for item in _mapping_sequence(state.get("aliases"))
    }
    result: list[dict[str, object]] = []
    for requirement in requirements:
        requirement_id = _identifier(requirement, "id", "requirement_id", "artifact_id")
        change_id = str(requirement.get("change_id", ""))
        if requirement_id is None or change_id == canonical_id:
            continue
        original_keys = _requirement_keys(requirement)
        assigned = {
            effective
            for (owner, _), effective in aliases.items()
            if owner == requirement_id and effective
        }
        preferred = next(iter(assigned), _preferred_key(requirement))
        if not preferred:
            continue
        effective = preferred if preferred not in reserved else _available_key(
            preferred,
            existing_keys,
            reserved,
        )
        reserved.add(effective)
        for old_key in original_keys:
            if aliases.get((requirement_id, old_key)) == effective:
                continue
            if old_key != effective:
                result.append({
                    "requirement_id": str(_as_uuid(
                        requirement_id,
                        "A project requirement has an invalid UUID.",
                    )),
                    "old_key": old_key,
                    "new_key": effective,
                })
    result.sort(key=lambda item: (str(item["requirement_id"]), str(item["old_key"])))
    return result


def _plan_renumberings(value: object, state: Mapping[str, object]) -> list[dict[str, object]]:
    local_requirements = {
        _identifier(item, "id", "requirement_id", "artifact_id")
        for item in _mapping_sequence(state.get("requirements"))
        if _belongs_to_project(item, state)
    }
    result: list[dict[str, object]] = []
    for item in _mapping_sequence(value):
        requirement_id = _identifier(item, "requirement_id")
        old_key = item.get("old_key", item.get("original_key"))
        new_key = item.get("effective_key", item.get("new_key"))
        if (
            requirement_id in local_requirements
            and isinstance(old_key, str)
            and isinstance(new_key, str)
            and old_key != new_key
        ):
            result.append({
                "requirement_id": str(_as_uuid(
                    requirement_id,
                    "A planned requirement has an invalid UUID.",
                )),
                "old_key": old_key,
                "new_key": new_key,
            })
    result.sort(key=lambda item: (str(item["requirement_id"]), str(item["old_key"])))
    return result


def _available_key(base: str, existing: set[str], reserved: set[str]) -> str:
    if base not in reserved:
        return base
    suffix = 2
    while True:
        candidate = f"{base}-{suffix:03d}"
        if candidate not in existing and candidate not in reserved:
            return candidate
        suffix += 1


def _requirement_keys(requirement: Mapping[str, object]) -> tuple[str, ...]:
    values = {
        value.strip()
        for field in ("key", "requirement_key", "old_key")
        if isinstance((value := requirement.get(field)), str) and value.strip()
    }
    return tuple(sorted(values))


def _preferred_key(requirement: Mapping[str, object]) -> str:
    keys = _requirement_keys(requirement)
    current = requirement.get("key", requirement.get("requirement_key", ""))
    if isinstance(current, str) and current.strip():
        return current.strip()
    return min(keys, default="")


def _public_blockers(value: object, state: Mapping[str, object]) -> list[dict[str, object]]:
    local_ids = {
        identifier
        for field in ("changes", "requirements", "artifacts")
        for entry in _mapping_sequence(state.get(field))
        if _belongs_to_project(entry, state)
        if (identifier := _identifier(
            entry,
            "change_id" if field == "changes" else "id",
            "requirement_id",
            "artifact_id",
        )) is not None
    }
    blockers: list[dict[str, object]] = []
    for item in _mapping_sequence(value):
        blocker: dict[str, object] = {
            "code": str(item.get("code", "UNKNOWN")),
            "message": str(item.get("message", "")),
        }
        artifact_id = item.get("artifact_id")
        if artifact_id is not None and str(artifact_id) in local_ids:
            try:
                blocker["artifact_id"] = UUID(str(artifact_id))
            except ValueError as error:
                raise FlowInventoryError(
                    "A project blocker has an invalid artifact UUID."
                ) from error
        blockers.append(blocker)
    return blockers


def _project_scope_state(state: Mapping[str, object]) -> dict[str, object]:
    scoped = deepcopy(dict(state))
    for field in ("changes", "requirements", "aliases", "artifacts", "references", "traceability_relations"):
        value = scoped.get(field)
        if isinstance(value, Sequence) and not isinstance(value, (str, bytes, bytearray)):
            scoped[field] = [
                item
                for item in value
                if not isinstance(item, Mapping) or _belongs_to_project(item, state)
            ]
    return scoped


def _stable_digest(state: Mapping[str, object]) -> str:
    encoded = json.dumps(
        _json_value(state),
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def _json_value(value: object) -> object:
    if isinstance(value, UUID):
        return str(value)
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, Mapping):
        return {str(key): _json_value(item) for key, item in value.items()}
    if isinstance(value, Sequence) and not isinstance(value, (str, bytes, bytearray)):
        normalized = [_json_value(item) for item in value]
        return sorted(
            normalized,
            key=lambda item: json.dumps(item, sort_keys=True, separators=(",", ":")),
        )
    return value


def _mapping_sequence(value: object) -> tuple[Mapping[str, object], ...]:
    if not isinstance(value, Sequence) or isinstance(value, (str, bytes, bytearray)):
        return ()
    return tuple(item for item in value if isinstance(item, Mapping))


def _change_id(change: Mapping[str, object]) -> str | None:
    identifier = _identifier(change, "change_id", "id")
    if identifier is None:
        return None
    try:
        return str(UUID(identifier))
    except (TypeError, ValueError, AttributeError) as error:
        raise FlowInventoryError("A project change has an invalid UUID.") from error


def _as_uuid(value: str, message: str) -> UUID:
    try:
        return UUID(value)
    except (TypeError, ValueError, AttributeError) as error:
        raise FlowInventoryError(message) from error


def _identifier(entry: Mapping[str, object], *fields: str) -> str | None:
    for field in fields:
        value = entry.get(field)
        if value is not None:
            return str(value)
    return None


def _belongs_to_project(entry: Mapping[str, object], state: Mapping[str, object]) -> bool:
    project_id = entry.get("project_id")
    return project_id is None or str(project_id) == str(state.get("project_id"))


def _status(change: Mapping[str, object]) -> str:
    value = change.get("status", "draft")
    return value.lower() if isinstance(value, str) else "draft"


def _change_key(change: Mapping[str, object]) -> str:
    value = change.get("change_key")
    if not isinstance(value, str):
        raise FlowInventoryError("A project change is missing its public change key.")
    return value
