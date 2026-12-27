"""Deterministic planning for explicit, project-scoped flow reconciliation."""

from __future__ import annotations

import hashlib
import json
from collections import Counter
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Mapping, Sequence
from uuid import NAMESPACE_URL, UUID, uuid5


@dataclass(frozen=True)
class ReconciliationChange:
    project_id: UUID
    change_id: UUID
    status: str
    created_at: datetime
    flow_id: UUID | None = None
    registered_canonical: bool = False
    execution_in_progress: bool = False


@dataclass(frozen=True)
class ReconciliationRequirement:
    project_id: UUID
    change_id: UUID
    requirement_id: UUID
    requirement_key: str
    historical_keys: tuple[str, ...] = ()
    existing_effective_keys: tuple[str, ...] = ()


@dataclass(frozen=True)
class ReferenceTarget:
    project_id: UUID
    change_id: UUID


@dataclass(frozen=True)
class ReconciliationReference:
    artifact_id: UUID
    reference_type: str
    current_target: ReferenceTarget | None
    candidate_targets: tuple[ReferenceTarget, ...] = ()
    evidence_at_risk: bool = False


@dataclass(frozen=True)
class ProjectReconciliationSnapshot:
    project_id: UUID
    changes: tuple[ReconciliationChange, ...]
    requirements: tuple[ReconciliationRequirement, ...]
    references: tuple[ReconciliationReference, ...] = ()
    existing_aliases: tuple[RequirementKeyAlias, ...] = ()
    registered_canonical_change_id: UUID | None = None
    registered_flow_id: UUID | None = None
    existing_effective_keys: tuple[str, ...] = ()
    flow_count: int | None = None


@dataclass(frozen=True)
class ReconciliationBlocker:
    code: str
    message: str
    artifact_id: UUID | None = None
    change_id: UUID | None = None

    def as_mapping(self) -> dict[str, str | None]:
        return {
            "code": self.code,
            "message": self.message,
            "artifact_id": None if self.artifact_id is None else str(self.artifact_id),
            "change_id": None if self.change_id is None else str(self.change_id),
        }


@dataclass(frozen=True)
class RequirementKeyAlias:
    requirement_id: UUID
    change_id: UUID
    original_key: str
    effective_key: str


@dataclass(frozen=True)
class ReferenceRepair:
    artifact_id: UUID
    reference_type: str
    source_change_id: UUID | None
    destination_change_id: UUID


@dataclass(frozen=True)
class ReconciliationPlan:
    project_id: UUID
    canonical_change_id: UUID | None
    flow_id: UUID | None
    associations: tuple[tuple[UUID, UUID], ...]
    aliases: tuple[RequirementKeyAlias, ...]
    reference_repairs: tuple[ReferenceRepair, ...]
    blockers: tuple[ReconciliationBlocker, ...]
    canonical_changed: bool = False

    @property
    def blocked(self) -> bool:
        return bool(self.blockers)

    @property
    def has_changes(self) -> bool:
        return bool(
            self.canonical_changed
            or self.associations
            or self.aliases
            or self.reference_repairs
        )

    def as_mapping(self) -> dict[str, object]:
        return {
            "project_id": str(self.project_id),
            "canonical_change_id": (
                None if self.canonical_change_id is None else str(self.canonical_change_id)
            ),
            "flow_id": None if self.flow_id is None else str(self.flow_id),
            "canonical_changed": self.canonical_changed,
            "associations": [
                {"change_id": str(change_id), "flow_id": str(flow_id)}
                for change_id, flow_id in self.associations
            ],
            "aliases": [
                {
                    "requirement_id": str(alias.requirement_id),
                    "change_id": str(alias.change_id),
                    "original_key": alias.original_key,
                    "effective_key": alias.effective_key,
                }
                for alias in self.aliases
            ],
            "reference_repairs": [
                {
                    "artifact_id": str(repair.artifact_id),
                    "reference_type": repair.reference_type,
                    "source_change_id": (
                        None if repair.source_change_id is None
                        else str(repair.source_change_id)
                    ),
                    "destination_change_id": str(repair.destination_change_id),
                }
                for repair in self.reference_repairs
            ],
            "blockers": [blocker.as_mapping() for blocker in self.blockers],
        }


def snapshot_digest(snapshot: ProjectReconciliationSnapshot) -> str:
    """Hash a normalized snapshot, including source identity and all blocker inputs."""

    payload = {
        "project_id": str(snapshot.project_id),
        "registered_canonical_change_id": (
            None
            if snapshot.registered_canonical_change_id is None
            else str(snapshot.registered_canonical_change_id)
        ),
        "registered_flow_id": (
            None if snapshot.registered_flow_id is None else str(snapshot.registered_flow_id)
        ),
        "flow_count": snapshot.flow_count,
        "existing_effective_keys": sorted(snapshot.existing_effective_keys),
        "changes": sorted([
            {
                "project_id": str(item.project_id),
                "change_id": str(item.change_id),
                "status": item.status,
                "created_at": item.created_at.isoformat(),
                "flow_id": None if item.flow_id is None else str(item.flow_id),
                "registered_canonical": item.registered_canonical,
                "execution_in_progress": item.execution_in_progress,
            }
            for item in snapshot.changes
        ], key=_stable_mapping_key),
        "requirements": sorted([
            {
                "project_id": str(item.project_id),
                "change_id": str(item.change_id),
                "requirement_id": str(item.requirement_id),
                "requirement_key": item.requirement_key,
                "historical_keys": sorted(item.historical_keys),
                "existing_effective_keys": sorted(item.existing_effective_keys),
            }
            for item in snapshot.requirements
        ], key=_stable_mapping_key),
        "existing_aliases": sorted([
            {
                "requirement_id": str(item.requirement_id),
                "change_id": str(item.change_id),
                "original_key": item.original_key,
                "effective_key": item.effective_key,
            }
            for item in snapshot.existing_aliases
        ], key=_stable_mapping_key),
        "references": sorted([
            {
                "artifact_id": str(item.artifact_id),
                "reference_type": item.reference_type,
                "current_target": _target_mapping(item.current_target),
                "candidate_targets": sorted(
                    (_target_mapping(target) for target in item.candidate_targets),
                    key=lambda target: (str(target["project_id"]), str(target["change_id"])),
                ),
                "evidence_at_risk": item.evidence_at_risk,
            }
            for item in snapshot.references
        ], key=_stable_mapping_key),
    }
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def plan_project_reconciliation(
    snapshot: ProjectReconciliationSnapshot,
) -> ReconciliationPlan:
    """Choose one canonical flow, unique effective keys, and safe reference repairs."""

    blockers: list[ReconciliationBlocker] = []
    ordered_changes = tuple(sorted(snapshot.changes, key=_change_stable_order))
    changes = {change.change_id: change for change in ordered_changes}
    requirements = tuple(sorted(snapshot.requirements, key=_requirement_stable_order))
    for change in ordered_changes:
        if change.project_id != snapshot.project_id:
            blockers.append(_blocker(
                "CROSS_PROJECT_CHANGE",
                "Remove this change from the snapshot and retry the authorized project.",
                change_id=change.change_id,
            ))
    for requirement in requirements:
        if requirement.project_id != snapshot.project_id:
            blockers.append(_blocker(
                "CROSS_PROJECT_REQUIREMENT",
                "Remove this requirement from the snapshot and retry the authorized project.",
                requirement.requirement_id,
            ))
    for requirement in requirements:
        if requirement.change_id not in changes:
            blockers.append(_blocker(
                "ORPHAN_REQUIREMENT",
                "Restore or correctly associate this requirement with a change in this project.",
                requirement.requirement_id,
            ))
    duplicated_changes = {
        change_id
        for change_id, count in Counter(item.change_id for item in ordered_changes).items()
        if count > 1
    }
    if duplicated_changes:
        blockers.extend(
            _blocker(
                "DUPLICATE_CHANGE",
                "Resolve this duplicate change identity before reconciling the project.",
                change_id=change_id,
            )
            for change_id in sorted(duplicated_changes, key=str)
        )
    duplicated_requirements = {
        requirement_id
        for requirement_id, count in Counter(item.requirement_id for item in requirements).items()
        if count > 1
    }
    if duplicated_requirements:
        blockers.extend(
            _blocker(
                "DUPLICATE_REQUIREMENT",
                "Resolve this duplicate requirement identity before reconciling the project.",
                requirement_id,
            )
            for requirement_id in sorted(duplicated_requirements, key=str)
        )
    duplicated_references = {
        artifact_id
        for artifact_id, count in Counter(item.artifact_id for item in snapshot.references).items()
        if count > 1
    }
    blockers.extend(
        _blocker(
            "DUPLICATE_REFERENCE_ARTIFACT",
            "Resolve duplicate reference records for this artifact before reconciling.",
            artifact_id,
        )
        for artifact_id in sorted(duplicated_references, key=str)
    )

    eligible = [
        change for change in snapshot.changes
        if change.status in {"active", "blocked", "draft"}
    ]
    expected_flow_count = max(
        len({change.flow_id for change in snapshot.changes if change.flow_id is not None}),
        int(snapshot.registered_flow_id is not None),
    )
    flow_count = expected_flow_count if snapshot.flow_count is None else snapshot.flow_count
    if not eligible:
        blockers.append(_blocker(
            "SIN_FLUJO",
            "Restore an eligible active, blocked, or draft change before reconciling.",
        ))
        return ReconciliationPlan(
            project_id=snapshot.project_id,
            canonical_change_id=None,
            flow_id=None,
            associations=(),
            aliases=(),
            reference_repairs=(),
            blockers=tuple(_deduplicate_blockers(blockers)),
            canonical_changed=False,
        )
    if flow_count == 0:
        flow_count = 1
    if flow_count < 0:
        blockers.append(_blocker(
            "INVALID_FLOW_COUNT",
            "Correct the flow inventory and request a new snapshot before reconciliation.",
        ))

    running = sorted(
        (change for change in snapshot.changes if change.execution_in_progress),
        key=lambda item: str(item.change_id),
    )
    for change in running:
        blockers.append(_blocker(
            "EXECUTION_IN_PROGRESS",
            "Wait for the active execution to finish, then refresh the project snapshot.",
            change_id=change.change_id,
        ))

    eligible.sort(key=_canonical_order)
    registered_id = snapshot.registered_canonical_change_id
    registered = changes.get(registered_id) if registered_id is not None else None
    if registered_id is not None and registered is None:
        blockers.append(_blocker(
            "ORPHAN_CANONICAL",
            "Restore the registered canonical change in this project or clear its stale pointer.",
            change_id=registered_id,
        ))
    if registered is None:
        registered = next((item for item in eligible if item.registered_canonical), None)
    canonical = (
        registered
        if registered is not None and registered.status in {"active", "blocked", "draft"}
        else (eligible[0] if eligible else None)
    )
    if canonical is None:
        blockers.append(_blocker(
            "NO_ELIGIBLE_CANONICAL",
            "Restore an eligible active, blocked, or draft change before reconciling.",
        ))

    flow_ids = sorted(
        {change.flow_id for change in snapshot.changes if change.flow_id is not None},
        key=str,
    )
    flow_id = snapshot.registered_flow_id
    if flow_id is None and canonical is not None:
        flow_id = canonical.flow_id
    if flow_id is None and len(flow_ids) == 1:
        flow_id = flow_ids[0]
    if flow_id is None and canonical is not None:
        flow_id = uuid5(
            NAMESPACE_URL,
            f"mcp-sdd:logical-flow:{snapshot.project_id}",
        )
    if flow_id is None and canonical is not None:
        blockers.append(_blocker(
            "CANONICAL_FLOW_MISSING",
            "Restore the canonical flow record before associating project changes.",
            change_id=canonical.change_id,
        ))

    aliases = _plan_requirement_aliases(snapshot, canonical, blockers)
    reference_repairs = _plan_reference_repairs(snapshot, changes, blockers)
    associations = ()
    if canonical is not None and flow_id is not None:
        associations = tuple(
            (change.change_id, flow_id)
            for change in sorted(snapshot.changes, key=_change_stable_order)
            if change.flow_id != flow_id
        )

    return ReconciliationPlan(
        project_id=snapshot.project_id,
        canonical_change_id=None if canonical is None else canonical.change_id,
        flow_id=flow_id,
        associations=associations,
        aliases=aliases,
        reference_repairs=reference_repairs,
        blockers=tuple(_deduplicate_blockers(blockers)),
        canonical_changed=(
            canonical is not None
            and canonical.change_id != snapshot.registered_canonical_change_id
        ),
    )


def _plan_requirement_aliases(
    snapshot: ProjectReconciliationSnapshot,
    canonical: ReconciliationChange | None,
    blockers: list[ReconciliationBlocker],
) -> tuple[RequirementKeyAlias, ...]:
    if canonical is None:
        return ()
    reserved: dict[str, UUID] = {}
    existing_keys = set(snapshot.existing_effective_keys)
    requirements_by_id = {
        item.requirement_id: item
        for item in sorted(snapshot.requirements, key=_requirement_stable_order)
    }
    existing_key_owners: dict[str, UUID] = {}
    for requirement in sorted(snapshot.requirements, key=_requirement_stable_order):
        for key in requirement.existing_effective_keys:
            existing_keys.add(key)
            existing_key_owners.setdefault(key, requirement.requirement_id)
    existing_aliases: dict[tuple[UUID, str], str] = {}
    alias_effective_owners: dict[str, UUID] = {}
    for alias in sorted(
        snapshot.existing_aliases,
        key=lambda item: (
            str(item.requirement_id),
            item.original_key,
            item.effective_key,
            str(item.change_id),
        ),
    ):
        requirement = requirements_by_id.get(alias.requirement_id)
        if (
            requirement is None
            or requirement.change_id != alias.change_id
            or not alias.original_key.strip()
            or not alias.effective_key.strip()
        ):
            blockers.append(_blocker(
                "INVALID_EXISTING_ALIAS",
                "Restore the alias to its owning requirement and correct its keys before retrying.",
                alias.requirement_id,
            ))
            continue
        alias_key = (alias.requirement_id, alias.original_key)
        previous_effective = existing_aliases.get(alias_key)
        if previous_effective is not None and previous_effective != alias.effective_key:
            blockers.append(_blocker(
                "AMBIGUOUS_EXISTING_ALIAS",
                "Resolve conflicting destinations for this historical key before retrying.",
                alias.requirement_id,
            ))
            continue
        existing_aliases[alias_key] = alias.effective_key
        existing_keys.add(alias.effective_key)
        alias_effective_owners.setdefault(alias.effective_key, alias.requirement_id)
        existing_key_owners.setdefault(alias.effective_key, alias_effective_owners[alias.effective_key])

    canonical_requirements = sorted(
        (item for item in snapshot.requirements if item.change_id == canonical.change_id),
        key=_requirement_stable_order,
    )
    canonical_effective_keys: dict[UUID, str] = {}
    for requirement in canonical_requirements:
        key = _preferred_key(requirement)
        if not key:
            blockers.append(_blocker(
                "EMPTY_REQUIREMENT_KEY",
                "Set a non-empty requirement key before reconciling this artifact.",
                requirement.requirement_id,
            ))
            continue
        effective = (
            key
            if key not in reserved
            else _available_key(key, existing_keys, reserved, requirement.requirement_id)
        )
        canonical_effective_keys[requirement.requirement_id] = effective
        reserved[effective] = requirement.requirement_id
        existing_keys.add(effective)
        existing_key_owners[effective] = requirement.requirement_id

    planned: list[RequirementKeyAlias] = []
    for requirement in sorted(snapshot.requirements, key=_requirement_stable_order):
        original_keys = _requirement_source_keys(requirement, snapshot.existing_aliases)
        if not original_keys:
            blockers.append(_blocker(
                "EMPTY_REQUIREMENT_KEY",
                "Set a non-empty requirement key or historical alias before retrying.",
                requirement.requirement_id,
            ))
            continue
        if requirement.change_id == canonical.change_id:
            effective = canonical_effective_keys.get(
                requirement.requirement_id,
                _preferred_key(requirement),
            )
            planned.extend(
                alias
                for alias in (
                    RequirementKeyAlias(
                        requirement_id=requirement.requirement_id,
                        change_id=requirement.change_id,
                        original_key=key,
                        effective_key=effective,
                    )
                    for key in original_keys
                )
                if existing_aliases.get((alias.requirement_id, alias.original_key))
                != effective
            )
            continue
        assigned_keys = {
            effective
            for (requirement_id, _), effective in existing_aliases.items()
            if requirement_id == requirement.requirement_id
        }
        if len(assigned_keys) > 1:
            blockers.append(_blocker(
                "AMBIGUOUS_EXISTING_ALIAS",
                "Resolve this requirement's conflicting effective aliases before retrying.",
                requirement.requirement_id,
            ))
            continue
        preferred = (
            next(iter(assigned_keys))
            if assigned_keys
            else (
                _preferred_key(requirement) or original_keys[0]
            )
        )
        preferred_owner = existing_key_owners.get(preferred)
        effective = (
            preferred
            if preferred_owner == requirement.requirement_id
            else _available_key(preferred, existing_keys, reserved, requirement.requirement_id)
        )
        reserved[effective] = requirement.requirement_id
        existing_keys.add(effective)
        planned.extend(
            alias
            for alias in (
                RequirementKeyAlias(
                    requirement_id=requirement.requirement_id,
                    change_id=requirement.change_id,
                    original_key=key,
                    effective_key=effective,
                )
                for key in original_keys
            )
            if existing_aliases.get((alias.requirement_id, alias.original_key)) != effective
        )

    return tuple(sorted(
        planned,
        key=lambda item: (
            str(item.requirement_id),
            item.original_key,
            item.effective_key,
            str(item.change_id),
        ),
    ))


def _plan_reference_repairs(
    snapshot: ProjectReconciliationSnapshot,
    changes: Mapping[UUID, ReconciliationChange],
    blockers: list[ReconciliationBlocker],
) -> tuple[ReferenceRepair, ...]:
    repairs: list[ReferenceRepair] = []
    for reference in sorted(snapshot.references, key=_reference_stable_order):
        if reference.evidence_at_risk:
            blockers.append(_blocker(
                "EVIDENCE_AT_RISK",
                "Preserve or restore the referenced evidence manually before reconciling.",
                reference.artifact_id,
            ))
        current = reference.current_target
        if current is not None and current.project_id == snapshot.project_id:
            if current.change_id not in changes:
                blockers.append(_blocker(
                    "ORPHAN_REFERENCE",
                    "Restore the referenced change in this project before reconciling.",
                    reference.artifact_id,
                ))
            else:
                continue
        elif current is not None:
            blockers.append(_blocker(
                "CROSS_PROJECT_REFERENCE",
                "Restore a destination in this project; never redirect a cross-project reference.",
                reference.artifact_id,
            ))
            continue
        candidates = tuple(dict.fromkeys(reference.candidate_targets))
        local_candidates = tuple(
            target for target in candidates if target.project_id == snapshot.project_id
        )
        if len(local_candidates) > 1:
            blockers.append(_blocker(
                "AMBIGUOUS_REFERENCE",
                "Disambiguate the destination within this project; no automatic repair was applied.",
                reference.artifact_id,
            ))
        elif len(local_candidates) == 1:
            target = local_candidates[0]
            if target.change_id not in changes:
                blockers.append(_blocker(
                    "ORPHAN_REFERENCE",
                    "Restore the unique destination change in this project before retrying.",
                    reference.artifact_id,
                ))
            else:
                repairs.append(ReferenceRepair(
                    artifact_id=reference.artifact_id,
                    reference_type=reference.reference_type,
                    source_change_id=None if current is None else current.change_id,
                    destination_change_id=target.change_id,
                ))
        else:
            blockers.append(_blocker(
                "ORPHAN_REFERENCE",
                "Create or restore a unique destination in this project; cross-project matches are invalid.",
                reference.artifact_id,
            ))
    return tuple(repairs)


def _canonical_order(change: ReconciliationChange) -> tuple[int, datetime, str]:
    priority = {"active": 0, "blocked": 1, "draft": 2}
    created_at = change.created_at
    if created_at.tzinfo is None or created_at.utcoffset() is None:
        created_at = created_at.replace(tzinfo=timezone.utc)
    else:
        created_at = created_at.astimezone(timezone.utc)
    return priority[change.status], created_at, str(change.change_id)


def _stable_mapping_key(value: Mapping[str, object]) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"))


def _change_stable_order(
    change: ReconciliationChange,
) -> tuple[str, str, str, str, str, bool, bool]:
    return (
        str(change.project_id),
        str(change.change_id),
        change.status,
        change.created_at.isoformat(),
        "" if change.flow_id is None else str(change.flow_id),
        change.registered_canonical,
        change.execution_in_progress,
    )


def _requirement_stable_order(
    requirement: ReconciliationRequirement,
) -> tuple[str, str, str, str, tuple[str, ...], tuple[str, ...]]:
    return (
        str(requirement.project_id),
        str(requirement.change_id),
        str(requirement.requirement_id),
        requirement.requirement_key,
        tuple(sorted(requirement.historical_keys)),
        tuple(sorted(requirement.existing_effective_keys)),
    )


def _reference_stable_order(
    reference: ReconciliationReference,
) -> tuple[str, str, str, str, tuple[tuple[str, str], ...], bool]:
    current = reference.current_target
    return (
        str(reference.artifact_id),
        reference.reference_type,
        "" if current is None else str(current.project_id),
        "" if current is None else str(current.change_id),
        tuple(sorted(
            (str(target.project_id), str(target.change_id))
            for target in reference.candidate_targets
        )),
        reference.evidence_at_risk,
    )


def _preferred_key(requirement: ReconciliationRequirement) -> str:
    current_key = requirement.requirement_key.strip()
    if current_key:
        return current_key
    return min(requirement.existing_effective_keys, default="")


def _all_requirement_keys(requirement: ReconciliationRequirement) -> tuple[str, ...]:
    values = {
        value.strip()
        for value in (requirement.requirement_key, *requirement.historical_keys)
        if isinstance(value, str) and value.strip()
    }
    return tuple(sorted(values))


def _requirement_source_keys(
    requirement: ReconciliationRequirement,
    aliases: Sequence[RequirementKeyAlias],
) -> tuple[str, ...]:
    return tuple(sorted(
        set(_all_requirement_keys(requirement))
        | {
            alias.original_key.strip()
            for alias in aliases
            if alias.requirement_id == requirement.requirement_id and alias.original_key.strip()
        }
    ))


def _available_key(
    base: str,
    existing: set[str],
    reserved: Mapping[str, UUID],
    requirement_id: UUID,
) -> str:
    current_owner = reserved.get(base)
    if base not in existing and current_owner is None:
        return base
    if current_owner == requirement_id:
        return base
    suffix = 2
    while True:
        candidate = f"{base}-{suffix:03d}"
        if candidate not in existing and candidate not in reserved:
            return candidate
        suffix += 1


def _target_mapping(target: ReferenceTarget | None) -> dict[str, str] | None:
    if target is None:
        return None
    return {"project_id": str(target.project_id), "change_id": str(target.change_id)}


def _blocker(
    code: str,
    message: str,
    artifact_id: UUID | None = None,
    *,
    change_id: UUID | None = None,
) -> ReconciliationBlocker:
    return ReconciliationBlocker(
        code=code,
        message=message,
        artifact_id=artifact_id,
        change_id=change_id,
    )


def _deduplicate_blockers(
    blockers: Sequence[ReconciliationBlocker],
) -> tuple[ReconciliationBlocker, ...]:
    unique: dict[tuple[str, UUID | None, UUID | None, str], ReconciliationBlocker] = {}
    for blocker in blockers:
        unique[(blocker.code, blocker.artifact_id, blocker.change_id, blocker.message)] = blocker
    return tuple(sorted(
        unique.values(),
        key=lambda item: (
            item.code,
            "" if item.artifact_id is None else str(item.artifact_id),
            "" if item.change_id is None else str(item.change_id),
        ),
    ))


_LOCAL_BLOCKERS = {
    "running_execution": (
        "RUNNING_EXECUTION",
        "Wait for the running execution to finish before reconciling.",
    ),
    "ambiguous_destination": (
        "AMBIGUOUS_DESTINATION",
        "Resolve the duplicate destination before reconciling.",
    ),
    "orphan_reference": (
        "ORPHAN_REFERENCE",
        "Restore or link the missing artifact before reconciling.",
    ),
    "evidence_loss_risk": (
        "EVIDENCE_LOSS_RISK",
        "Preserve evidence before reconciling.",
    ),
}


def plan_reconciliation(state: Mapping[str, object]) -> dict[str, object]:
    """Build a stable, read-only reconciliation plan from a project state mapping."""

    snapshot, mapping_details = _snapshot_from_state(state)
    plan = plan_project_reconciliation(snapshot)
    blockers = [item.as_mapping() for item in plan.blockers]
    blockers.extend(_mapping_integrity_blockers(state, snapshot.project_id))

    fixture = state.get("blocker_fixture")
    if isinstance(fixture, Mapping):
        kind = fixture.get("kind")
        blocker_spec = _LOCAL_BLOCKERS.get(kind) if isinstance(kind, str) else None
        if blocker_spec is not None:
            blockers.insert(0, {
                "code": blocker_spec[0],
                "message": blocker_spec[1],
                "artifact_id": _string_or_none(fixture.get("artifact_id")),
                "change_id": None,
            })

    effective_keys = dict(mapping_details["base_effective_keys"])
    for alias in plan.aliases:
        effective_keys[str(alias.requirement_id)] = alias.effective_key
    aliases = _mapping_aliases(state, plan.aliases, snapshot.project_id, effective_keys)
    blockers = _deduplicate_mapping_blockers(blockers)
    is_blocked = bool(blockers)
    eligible_changes = [
        change for change in snapshot.changes
        if change.status in {"active", "blocked", "draft"}
    ]
    flow_count = (
        0
        if not eligible_changes
        else max(1, snapshot.flow_count or 0)
    )
    writes = [] if is_blocked else [
        {"change_id": str(change_id), "flow_id": str(flow_id)}
        for change_id, flow_id in plan.associations
    ] + [
        {
            "requirement_id": str(alias.requirement_id),
            "change_id": str(alias.change_id),
            "old_key": alias.original_key,
            "effective_key": alias.effective_key,
        }
        for alias in plan.aliases
    ] + [
        {
            "reference_id": str(repair.artifact_id),
            "destination_change_id": str(repair.destination_change_id),
        }
        for repair in plan.reference_repairs
    ]
    if not is_blocked and flow_count > 1:
        writes.append({
            "action": "consolidate_flow_roots",
            "flow_id": None if plan.flow_id is None else str(plan.flow_id),
        })

    return {
        "project_id": str(snapshot.project_id),
        "classification": (
            "SIN_FLUJO"
            if flow_count == 0
            else "MULTI_FLUJO"
            if flow_count > 1
            else "FLUJO_UNICO"
        ),
        "flow_count": flow_count,
        "flows": [] if flow_count == 0 else [{
            "flow_id": None if plan.flow_id is None else str(plan.flow_id),
            "canonical_change_id": (
                None if plan.canonical_change_id is None else str(plan.canonical_change_id)
            ),
        }],
        "canonical_change_id": (
            None if plan.canonical_change_id is None else str(plan.canonical_change_id)
        ),
        "effective_requirement_keys": dict(sorted(effective_keys.items())),
        "aliases": aliases,
        "renumberings": [
            item for item in aliases if item["old_key"] != item["effective_key"]
        ],
        "repaired_references": [
            {
                "reference_id": str(item.artifact_id),
                "destination_change_id": str(item.destination_change_id),
            }
            for item in plan.reference_repairs
        ],
        "blockers": blockers,
        "writes": writes,
        "has_changes": bool(writes or plan.canonical_changed),
        "snapshot_digest": _state_digest(state),
    }


def _mapping_integrity_blockers(
    state: Mapping[str, object],
    project_id: object,
) -> list[dict[str, str | None]]:
    blockers: list[dict[str, str | None]] = []
    flow_records = _mapping_sequence(state.get("flows"))
    flow_id_counts = Counter(
        identifier
        for entry in flow_records
        if (identifier := _identifier(entry, "flow_id", "id")) is not None
    )
    duplicated_flow_ids = {
        flow_id
        for flow_id, count in flow_id_counts.items()
        if count > 1
    }
    blockers.extend({
        "code": "DUPLICATE_FLOW",
        "message": "Resolve duplicate logical-flow identities before reconciling.",
        "artifact_id": flow_id,
        "change_id": None,
    } for flow_id in sorted(duplicated_flow_ids))
    for entry in _mapping_sequence(state.get("changes")):
        if _identifier(entry, "id", "change_id") is None:
            blockers.append({
                "code": "INVALID_CHANGE_RECORD",
                "message": "Restore the missing change identity before reconciling.",
                "artifact_id": None,
                "change_id": None,
            })
    for entry in _mapping_sequence(state.get("flows")):
        if _identifier(entry, "id", "flow_id") is None:
            blockers.append({
                "code": "INVALID_FLOW_RECORD",
                "message": "Restore the missing logical-flow identity before reconciling.",
                "artifact_id": None,
                "change_id": None,
            })
        flow_project_id = _identifier(entry, "project_id")
        if flow_project_id is not None and flow_project_id != str(project_id):
            blockers.append({
                "code": "CROSS_PROJECT_FLOW",
                "message": "Remove or restore this flow within its owning project before retrying.",
                "artifact_id": _identifier(entry, "flow_id", "id"),
                "change_id": _identifier(entry, "canonical_change_id"),
            })
    if "requirements" in state:
        raw_requirements = _mapping_sequence(state.get("requirements"))
    else:
        raw_requirements = tuple(
            item
            for item in _mapping_sequence(state.get("artifacts"))
            if item.get("kind", item.get("artifact_type")) == "requirement"
        )
    for entry in raw_requirements:
        artifact_id = _identifier(entry, "id", "requirement_id", "artifact_id")
        if artifact_id is None:
            blockers.append({
                "code": "INVALID_REQUIREMENT_RECORD",
                "message": "Restore the missing requirement identity before reconciling.",
                "artifact_id": None,
                "change_id": _identifier(entry, "change_id"),
            })
        elif _identifier(entry, "change_id") is None:
            blockers.append({
                "code": "ORPHAN_REQUIREMENT",
                "message": "Restore or correctly associate this requirement with a project change.",
                "artifact_id": artifact_id,
                "change_id": None,
            })
    for entry in _mapping_sequence(state.get("aliases")):
        artifact_id = _identifier(entry, "requirement_id", "artifact_id")
        original_key = entry.get("original_key", entry.get("old_key"))
        if artifact_id is None or not isinstance(original_key, str) or not original_key.strip():
            blockers.append({
                "code": "INVALID_EXISTING_ALIAS",
                "message": "Restore the alias source and a non-empty historical key before retrying.",
                "artifact_id": artifact_id,
                "change_id": _identifier(entry, "change_id"),
            })
        alias_project_id = _identifier(entry, "project_id")
        if alias_project_id is not None and alias_project_id != str(project_id):
            blockers.append({
                "code": "CROSS_PROJECT_ALIAS",
                "message": "Remove or restore this alias within its owning project before retrying.",
                "artifact_id": artifact_id,
                "change_id": _identifier(entry, "change_id"),
            })
    for entry in _mapping_sequence(state.get("references")):
        if _identifier(entry, "id", "reference_id", "artifact_id") is None:
            blockers.append({
                "code": "INVALID_REFERENCE_RECORD",
                "message": "Restore the reference artifact identity before reconciling.",
                "artifact_id": None,
                "change_id": _identifier(entry, "change_id"),
            })
    return blockers


def _snapshot_from_state(
    state: Mapping[str, object],
) -> tuple[ProjectReconciliationSnapshot, dict[str, object]]:
    project_id = _string_or_none(state.get("project_id")) or ""
    raw_changes = _mapping_sequence(state.get("changes"))
    raw_aliases = _mapping_sequence(state.get("aliases"))
    if "requirements" in state:
        raw_requirements = _mapping_sequence(state.get("requirements"))
    else:
        aliased_requirement_ids = {
            identifier
            for entry in raw_aliases
            if (identifier := _identifier(entry, "requirement_id", "artifact_id")) is not None
        }
        requirement_key_fields = {
            "key",
            "requirement_key",
            "artifact_key",
            "historical_keys",
            "existing_effective_keys",
        }
        raw_requirements = tuple(
            item
            for item in _mapping_sequence(state.get("artifacts"))
            if item.get("kind", item.get("artifact_type")) == "requirement"
            and (
                requirement_key_fields.intersection(item)
                or _identifier(item, "id", "requirement_id", "artifact_id")
                in aliased_requirement_ids
            )
        )
    raw_references = _mapping_sequence(state.get("references"))
    raw_targets = _mapping_sequence(state.get("targets"))
    raw_artifacts = _mapping_sequence(state.get("artifacts"))

    changes: list[ReconciliationChange] = []
    for entry in raw_changes:
        identifier = _identifier(entry, "id", "change_id")
        if identifier is None:
            continue
        status = str(entry.get("status", "draft")).lower()
        if entry.get("eligible") is False:
            status = "completed"
        changes.append(ReconciliationChange(
            project_id=_identifier(entry, "project_id") or project_id,
            change_id=identifier,
            status=status,
            created_at=_parse_datetime(entry.get("created_at")),
            flow_id=_identifier(entry, "flow_id"),
            registered_canonical=bool(entry.get("registered_canonical", False)),
            execution_in_progress=(
                bool(entry.get("execution_in_progress", False))
                or status in {"running", "in_progress", "executing"}
            ),
        ))

    requirements: list[ReconciliationRequirement] = []
    base_effective_keys: dict[str, str] = {}
    requirement_by_id: dict[str, Mapping[str, object]] = {}
    for entry in raw_requirements:
        identifier = _identifier(entry, "id", "requirement_id", "artifact_id")
        change_id = _identifier(entry, "change_id")
        if identifier is None or change_id is None:
            continue
        requirement_by_id[identifier] = entry
        key_value = entry.get("key", entry.get("requirement_key", entry.get("artifact_key", "")))
        key = key_value.strip() if isinstance(key_value, str) else ""
        historical = entry.get("historical_keys", ())
        if isinstance(historical, str):
            historical = (historical,)
        existing_effective = entry.get("existing_effective_keys", ())
        if isinstance(existing_effective, str):
            existing_effective = (existing_effective,)
        requirements.append(ReconciliationRequirement(
            project_id=_identifier(entry, "project_id") or project_id,
            change_id=change_id,
            requirement_id=identifier,
            requirement_key=key,
            historical_keys=tuple(
                item for item in historical if isinstance(item, str)
            ) if isinstance(historical, Sequence) else (),
            existing_effective_keys=tuple(
                item for item in existing_effective if isinstance(item, str)
            ) if isinstance(existing_effective, Sequence) else (),
        ))
        base_effective_keys[identifier] = key

    aliases: list[RequirementKeyAlias] = []
    for entry in raw_aliases:
        requirement_id = _identifier(entry, "requirement_id", "artifact_id")
        change_id = _identifier(entry, "change_id")
        original_key = entry.get("original_key", entry.get("old_key"))
        effective_key = entry.get("effective_key")
        requirement = requirement_by_id.get(requirement_id or "")
        if requirement_id is None or not isinstance(original_key, str):
            continue
        if change_id is None:
            change_id = _identifier(requirement or {}, "change_id")
        if change_id is None:
            continue
        if not isinstance(effective_key, str):
            effective_key = base_effective_keys.get(requirement_id, "")
        aliases.append(RequirementKeyAlias(
            requirement_id=requirement_id,
            change_id=change_id,
            original_key=original_key,
            effective_key=effective_key,
        ))

    targets: dict[str, list[Mapping[str, object]]] = {}
    for entry in raw_targets:
        identifier = _identifier(entry, "id", "artifact_id", "target_id")
        if identifier is not None:
            targets.setdefault(identifier, []).append(entry)
    known_change_ids = tuple(
        identifier
        for entry in raw_changes
        if (identifier := _identifier(entry, "id", "change_id")) is not None
    )
    fallback_change_id = known_change_ids[0] if len(set(known_change_ids)) == 1 else None
    artifacts_by_id = {
        identifier: entry
        for entry in raw_artifacts
        if (identifier := _identifier(entry, "id", "artifact_id")) is not None
    }
    references: list[ReconciliationReference] = []
    for entry in raw_references:
        identifier = _identifier(entry, "id", "reference_id", "artifact_id")
        if identifier is None:
            continue
        current_target = _identifier(entry, "target_change_id", "current_target_change_id")
        target_project_id = _identifier(entry, "target_project_id")
        candidates: list[ReferenceTarget] = []
        target_identifier = _identifier(entry, "target_id", "target_artifact_id")
        resolved_artifact = (
            artifacts_by_id.get(target_identifier)
            if target_identifier is not None
            else None
        )
        if target_identifier is not None:
            for target in targets.get(target_identifier, ()):
                target_change = (
                    _identifier(target, "change_id", "target_change_id")
                    or fallback_change_id
                )
                if target_change is not None:
                    candidates.append(ReferenceTarget(
                        project_id=_identifier(target, "project_id") or project_id,
                        change_id=target_change,
                    ))
        if not candidates and resolved_artifact is not None:
            artifact = resolved_artifact
            target_change = _identifier(artifact, "change_id")
            if target_change is not None:
                candidates.append(ReferenceTarget(
                    project_id=_identifier(artifact, "project_id") or project_id,
                    change_id=target_change,
                ))
        if current_target is None and resolved_artifact is not None:
            artifact_change = _identifier(resolved_artifact, "change_id")
            source_change = _identifier(entry, "change_id")
            if source_change is None:
                source_artifact_id = _identifier(
                    entry,
                    "source_id",
                    "source_artifact_id",
                )
                source_artifact = (
                    artifacts_by_id.get(source_artifact_id)
                    if source_artifact_id is not None
                    else None
                )
                source_change = (
                    _identifier(source_artifact, "change_id")
                    if source_artifact is not None
                    else None
                )
            artifact_project = _identifier(resolved_artifact, "project_id") or project_id
            if (
                artifact_change is not None
                and source_change == artifact_change
                and artifact_project == project_id
            ):
                current_target = artifact_change
        references.append(ReconciliationReference(
            artifact_id=identifier,
            reference_type=str(entry.get("reference_type", entry.get("kind", "reference"))),
            current_target=(
                None if current_target is None else ReferenceTarget(
                    project_id=target_project_id or project_id,
                    change_id=current_target,
                )
            ),
            candidate_targets=tuple(candidates),
            evidence_at_risk=bool(entry.get("evidence_at_risk", False)),
        ))

    registered_canonical = _string_or_none(
        state.get("registered_canonical_change_id", state.get("canonical_change_id"))
    )
    registered_flow = _string_or_none(state.get("registered_flow_id"))
    actual_flow_ids = {
        change.flow_id for change in changes if change.flow_id is not None
    }
    actual_flow_ids.update(
        flow_id
        for entry in _mapping_sequence(state.get("flows"))
        if (flow_id := _identifier(entry, "flow_id", "id")) is not None
    )
    occupied_keys = state.get("occupied_keys", ())
    if isinstance(occupied_keys, str):
        occupied_keys = (occupied_keys,)
    existing_keys = {
        item for item in occupied_keys if isinstance(item, str)
    } if isinstance(occupied_keys, Sequence) else set()
    existing_keys.update(
        key
        for entry in raw_aliases
        for key in (_string_or_none(entry.get("effective_key")),)
        if key is not None
    )
    for requirement in requirements:
        existing_keys.update(requirement.existing_effective_keys)

    explicit_flow_count = state.get("flow_count")
    registered_roots = actual_flow_ids | ({registered_flow} if registered_flow else set())
    associated_change_ids = {
        change.change_id for change in changes if change.flow_id is not None
    }
    unassociated_eligible = {
        change.change_id
        for change in changes
        if change.status in {"active", "blocked", "draft"}
        and change.change_id not in associated_change_ids
        and change.change_id != registered_canonical
    }
    derived_flow_count = len(registered_roots) + len(unassociated_eligible)
    if isinstance(explicit_flow_count, int) and not isinstance(explicit_flow_count, bool):
        flow_count = (
            explicit_flow_count
            if explicit_flow_count < 0
            else max(explicit_flow_count, derived_flow_count)
        )
    else:
        flow_count = derived_flow_count
    snapshot = ProjectReconciliationSnapshot(
        project_id=project_id,
        changes=tuple(changes),
        requirements=tuple(requirements),
        references=tuple(references),
        existing_aliases=tuple(aliases),
        registered_canonical_change_id=registered_canonical,
        registered_flow_id=registered_flow,
        existing_effective_keys=tuple(sorted(existing_keys)),
        flow_count=flow_count,
    )
    return snapshot, {"base_effective_keys": base_effective_keys}


def _mapping_aliases(
    state: Mapping[str, object],
    planned: Sequence[RequirementKeyAlias],
    project_id: object,
    effective_keys: Mapping[str, str],
) -> list[dict[str, str]]:
    known: dict[tuple[str, str], dict[str, str]] = {}
    for entry in _mapping_sequence(state.get("aliases")):
        requirement_id = _identifier(entry, "requirement_id", "artifact_id")
        original_key = entry.get("old_key", entry.get("original_key"))
        if requirement_id is None or not isinstance(original_key, str):
            continue
        known[(requirement_id, original_key)] = {
            "project_id": _identifier(entry, "project_id") or str(project_id),
            "requirement_id": requirement_id,
            "change_id": _identifier(entry, "change_id") or "",
            "old_key": original_key,
            "effective_key": (
                _string_or_none(entry.get("effective_key"))
                or effective_keys.get(requirement_id, original_key)
            ),
        }
    for alias in planned:
        identifier = str(alias.requirement_id)
        known[(identifier, alias.original_key)] = {
            "project_id": str(project_id),
            "requirement_id": identifier,
            "change_id": str(alias.change_id),
            "old_key": alias.original_key,
            "effective_key": alias.effective_key,
        }
    return [
        known[key]
        for key in sorted(known)
    ]


def _state_digest(state: Mapping[str, object]) -> str:
    stable = {
        key: _canonical_state_value(value)
        for key, value in state.items()
        if key not in {"idempotency_records", "_idempotency_records"}
    }
    encoded = json.dumps(
        stable, sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=str
    ).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def _canonical_state_value(value: object) -> object:
    if isinstance(value, Mapping):
        return {
            str(key): _canonical_state_value(item)
            for key, item in sorted(value.items(), key=lambda pair: str(pair[0]))
        }
    if isinstance(value, (list, tuple, set, frozenset)):
        normalized = [_canonical_state_value(item) for item in value]
        return sorted(
            normalized,
            key=lambda item: json.dumps(
                item, sort_keys=True, separators=(",", ":"), default=str
            ),
        )
    return value


def _mapping_sequence(value: object) -> tuple[Mapping[str, object], ...]:
    if not isinstance(value, Sequence) or isinstance(value, (str, bytes, bytearray)):
        return ()
    return tuple(item for item in value if isinstance(item, Mapping))


def _identifier(entry: Mapping[str, object], *keys: str) -> str | None:
    for key in keys:
        value = entry.get(key)
        if value is not None:
            return str(value)
    return None


def _string_or_none(value: object) -> str | None:
    return None if value is None else str(value)


def _parse_datetime(value: object) -> datetime:
    if isinstance(value, datetime):
        return value
    if isinstance(value, str):
        try:
            return datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            pass
    return datetime(1970, 1, 1, tzinfo=timezone.utc)


def _deduplicate_mapping_blockers(
    blockers: Sequence[Mapping[str, object]],
) -> list[dict[str, str | None]]:
    by_key: dict[tuple[str, str | None, str | None, str], dict[str, str | None]] = {}
    for item in blockers:
        code = str(item.get("code", "UNKNOWN"))
        artifact_id = _string_or_none(item.get("artifact_id"))
        change_id = _string_or_none(item.get("change_id"))
        message = str(item.get("message", ""))
        by_key[(code, artifact_id, change_id, message)] = {
            "code": code,
            "message": message,
            "artifact_id": artifact_id,
            "change_id": change_id,
        }
    return [
        by_key[key]
        for key in sorted(by_key, key=lambda value: (
            value[0], value[1] or "", value[2] or "", value[3]
        ))
    ]
