"""Domain invariants for project-scoped logical-flow persistence."""

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import datetime
from types import MappingProxyType
from uuid import UUID


class SingleFlowInvariantError(ValueError):
    """An association, alias, or lineage record violates its domain contract."""


@dataclass(frozen=True)
class FlowAssociation:
    project_id: UUID
    flow_id: UUID
    change_id: UUID


@dataclass(frozen=True)
class EffectiveKeyAlias:
    project_id: UUID
    change_id: UUID
    original_key: str
    artifact_id: UUID
    effective_key: str


@dataclass(frozen=True)
class FlowLineage:
    project_id: UUID
    source_change_id: UUID
    destination_change_id: UUID
    recorded_at: datetime
    identifier_map: Mapping[str, str]


def associate_change(
    *,
    project_id: UUID,
    flow_project_id: UUID,
    flow_id: UUID,
    change_project_id: UUID,
    change_id: UUID,
) -> FlowAssociation:
    """Describe an association only when both existing records belong to the project."""

    if project_id != flow_project_id or project_id != change_project_id:
        raise SingleFlowInvariantError("Flow and change must belong to the requested project")
    return FlowAssociation(project_id=project_id, flow_id=flow_id, change_id=change_id)


def validate_aliases(
    project_id: UUID,
    aliases: Iterable[EffectiveKeyAlias],
) -> tuple[EffectiveKeyAlias, ...]:
    """Validate project scope and source uniqueness without merging alias targets."""

    validated = tuple(aliases)
    sources: set[tuple[UUID, str, UUID]] = set()
    for alias in validated:
        if alias.project_id != project_id:
            raise SingleFlowInvariantError("Alias belongs to a different project")
        if (
            not isinstance(alias.original_key, str)
            or not alias.original_key.strip()
            or not isinstance(alias.effective_key, str)
            or not alias.effective_key.strip()
        ):
            raise SingleFlowInvariantError("Alias keys must not be empty")
        source = (alias.change_id, alias.original_key, alias.artifact_id)
        if source in sources:
            raise SingleFlowInvariantError("Alias source must be unique within its project")
        sources.add(source)
    return validated


def record_lineage(
    *,
    project_id: UUID,
    source_project_id: UUID,
    source_change_id: UUID,
    destination_project_id: UUID,
    destination_change_id: UUID,
    recorded_at: datetime,
    identifier_map: Mapping[str, str],
) -> FlowLineage:
    """Build immutable lineage data; equal endpoints and identity maps are valid."""

    if project_id != source_project_id or project_id != destination_project_id:
        raise SingleFlowInvariantError("Lineage changes must belong to the requested project")
    if recorded_at.tzinfo is None or recorded_at.utcoffset() is None:
        raise SingleFlowInvariantError("Lineage timestamp must include a timezone")
    normalized_map: dict[str, str] = {}
    for source_identifier, destination_identifier in identifier_map.items():
        if (
            not isinstance(source_identifier, str)
            or not source_identifier.strip()
            or not isinstance(destination_identifier, str)
            or not destination_identifier.strip()
        ):
            raise SingleFlowInvariantError("Identifier mappings must not contain empty values")
        normalized_map[source_identifier] = destination_identifier
    return FlowLineage(
        project_id=project_id,
        source_change_id=source_change_id,
        destination_change_id=destination_change_id,
        recorded_at=recorded_at,
        identifier_map=MappingProxyType(normalized_map),
    )
