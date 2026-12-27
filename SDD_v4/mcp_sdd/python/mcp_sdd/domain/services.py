"""Internal domain services for core write operations."""

from collections.abc import Mapping
from uuid import UUID

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from mcp_sdd.db.models import (
    Artifact,
    ArtifactVersion,
    ChangePhase,
    EmbeddingJob,
    KnowledgeChunk,
    KnowledgeEmbedding,
    Project,
    Relation,
)
from mcp_sdd.domain.core import (
    ArtifactRef,
    ChangePhaseStatus,
    ProjectRef,
    ensure_expected_version,
    ensure_phase_completion_outputs,
    ensure_project_can_write,
    ensure_same_project_relation,
    next_artifact_version,
)


def create_project(
    session: Session,
    *,
    name: str,
    local_path: str,
    gitlab_repository_url: str | None = None,
) -> Project:
    project = Project(
        name=name,
        local_path=local_path,
        gitlab_repository_url=gitlab_repository_url,
        status="active",
    )
    session.add(project)
    return project


def create_artifact_version(
    session: Session,
    *,
    project: Project,
    artifact: Artifact,
    expected_version: int,
    content_hash: str,
    payload_json: Mapping[str, object],
    author: str | None = None,
    agent: str | None = None,
) -> ArtifactVersion:
    ensure_project_can_write(ProjectRef(project_id=project.project_id, status=project.status))
    version_number = next_artifact_version(
        ArtifactRef(
            artifact_id=artifact.artifact_id,
            project_id=artifact.project_id,
            current_version=artifact.current_version,
        ),
        expected_version=expected_version,
    )
    version = ArtifactVersion(
        artifact_id=artifact.artifact_id,
        project_id=artifact.project_id,
        version_number=version_number,
        content_hash=content_hash,
        payload_json=dict(payload_json),
        author=author,
        agent=agent,
    )
    old_chunk_ids = select(KnowledgeChunk.knowledge_chunk_id).where(
        KnowledgeChunk.project_id == project.project_id,
        KnowledgeChunk.artifact_id == artifact.artifact_id,
    )
    session.execute(
        update(KnowledgeEmbedding)
        .where(
            KnowledgeEmbedding.project_id == project.project_id,
            KnowledgeEmbedding.knowledge_chunk_id.in_(old_chunk_ids),
        )
        .values(is_stale=True, status="stale")
    )
    session.execute(
        update(EmbeddingJob)
        .where(
            EmbeddingJob.project_id == project.project_id,
            EmbeddingJob.artifact_id == artifact.artifact_id,
        )
        .values(status="stale", message="Artifact received a newer canonical version.")
    )
    artifact.current_version = version_number
    artifact.status = "active"
    session.add(version)
    return version


def create_relation(
    session: Session,
    *,
    project_id: UUID,
    source_artifact: Artifact,
    target_artifact: Artifact,
    relation_type: str,
    justification: str | None = None,
) -> Relation:
    ensure_same_project_relation(
        project_id,
        ArtifactRef(
            artifact_id=source_artifact.artifact_id,
            project_id=source_artifact.project_id,
            current_version=source_artifact.current_version,
        ),
        ArtifactRef(
            artifact_id=target_artifact.artifact_id,
            project_id=target_artifact.project_id,
            current_version=target_artifact.current_version,
        ),
    )
    relation = Relation(
        project_id=project_id,
        source_artifact_id=source_artifact.artifact_id,
        target_artifact_id=target_artifact.artifact_id,
        relation_type=relation_type,
        status="active",
        justification=justification,
    )
    session.add(relation)
    return relation


def update_change_phase(
    phase: ChangePhase,
    *,
    status: ChangePhaseStatus,
    output_artifacts: list[dict[str, object]] | None = None,
    blocking_reason: str | None = None,
    expected_version: int | None = None,
) -> ChangePhase:
    next_output_artifacts = phase.output_artifacts if output_artifacts is None else output_artifacts
    ensure_phase_completion_outputs(status, next_output_artifacts)
    phase.current_version = ensure_expected_version(phase.current_version, expected_version)

    phase.status = status
    phase.output_artifacts = next_output_artifacts
    phase.blocking_reason = blocking_reason
    return phase
