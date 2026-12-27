"""SQLAlchemy implementation of project-scoped search and embedding tools."""

from __future__ import annotations

from collections import Counter
from uuid import UUID

from sqlalchemy import and_, select, update
from sqlalchemy.orm import Session

from mcp_sdd.api.contracts import ProjectResolutionCandidate
from mcp_sdd.api.search_embedding_tools import (
    EmbeddingConfigLookupInput,
    EmbeddingJobSummary,
    EmbeddingModelConfigInput,
    EmbeddingModelConfigSummary,
    EmbeddingStatusInput,
    EmbeddingStatusPackage,
    IndexArtifactEmbeddingInput,
    KnowledgeSearchPackage,
    KnowledgeSearchResult,
    MarkArtifactEmbeddingsStaleInput,
    SearchKnowledgeInput,
    SemanticSearchKnowledgeInput,
)
from mcp_sdd.db.models import (
    Artifact,
    ArtifactVersion,
    EmbeddingJob,
    EmbeddingModelConfig,
    KnowledgeChunk,
    KnowledgeEmbedding,
    Project,
    Relation,
)
from mcp_sdd.domain.core import DomainError
from mcp_sdd.domain.errors import EMBEDDING_STATUS_NOT_FOUND, PROJECT_NOT_FOUND
from mcp_sdd.domain.knowledge import cosine_similarity, deterministic_embedding


class SqlAlchemySearchEmbeddingRepository:
    """Repository keeping canonical artifacts independent from provider execution."""

    def __init__(self, session: Session, *, embedding_provider=None, execution_config=None) -> None:
        self.session = session
        self.embedding_provider = embedding_provider or deterministic_embedding
        self.execution_config = execution_config or {}

    def find_projects(
        self, *, project_id=None, project_name=None, local_path=None, gitlab_repository_url=None
    ):
        statement = select(Project)
        filters = []
        if project_id is not None:
            filters.append(Project.project_id == project_id)
        if project_name is not None:
            filters.append(Project.name == project_name)
        if local_path is not None:
            filters.append(Project.local_path == local_path)
        if gitlab_repository_url is not None:
            filters.append(Project.gitlab_repository_url == gitlab_repository_url)
        if filters:
            statement = statement.where(and_(*filters))
        return [
            ProjectResolutionCandidate(
                project_id=project.project_id,
                project_name=project.name,
                local_path=project.local_path,
                gitlab_repository_url=project.gitlab_repository_url,
                status=project.status,
            )
            for project in self.session.scalars(statement)
        ]

    def upsert_embedding_model_config(
        self, project_id: UUID, request: EmbeddingModelConfigInput
    ) -> EmbeddingModelConfigSummary:
        config = self.session.scalar(
            select(EmbeddingModelConfig).where(
                EmbeddingModelConfig.project_id == project_id,
                EmbeddingModelConfig.provider_key == request.provider_key,
                EmbeddingModelConfig.model_name == request.model_name,
            )
        )
        if config is None:
            config = EmbeddingModelConfig(
                project_id=project_id,
                provider_key=request.provider_key,
                model_name=request.model_name,
            )
            self.session.add(config)
        else:
            config.current_version += 1
        config.api_base_url = request.api_base_url
        config.api_key_env_var = request.api_key_env_var
        config.dimensions = request.dimensions
        config.task_mode = request.task_mode
        config.is_default = request.is_default
        config.status = request.status
        self.session.flush()
        return self._config_summary(config)

    def get_embedding_model_config(
        self, project_id: UUID, request: EmbeddingConfigLookupInput
    ) -> EmbeddingModelConfigSummary:
        statement = select(EmbeddingModelConfig).where(
            EmbeddingModelConfig.project_id == project_id
        )
        if request.embedding_config_id is not None:
            statement = statement.where(
                EmbeddingModelConfig.embedding_config_id == request.embedding_config_id
            )
        if request.provider_key is not None:
            statement = statement.where(EmbeddingModelConfig.provider_key == request.provider_key)
        if not request.include_disabled:
            statement = statement.where(EmbeddingModelConfig.status == "active")
        config = self.session.scalar(
            statement.order_by(
                EmbeddingModelConfig.is_default.desc(), EmbeddingModelConfig.updated_at.desc()
            )
        )
        if config is None:
            raise DomainError(EMBEDDING_STATUS_NOT_FOUND, "Embedding model config does not exist")
        return self._config_summary(config)

    def index_artifact_embedding(
        self, project_id: UUID, request: IndexArtifactEmbeddingInput
    ) -> EmbeddingJobSummary:
        artifact = self.session.scalar(
            select(Artifact).where(
                Artifact.artifact_id == request.artifact_id, Artifact.project_id == project_id
            )
        )
        version = self.session.scalar(
            select(ArtifactVersion).where(
                ArtifactVersion.artifact_version_id == request.artifact_version_id,
                ArtifactVersion.artifact_id == request.artifact_id,
                ArtifactVersion.project_id == project_id,
            )
        )
        if artifact is None or version is None:
            raise DomainError(
                PROJECT_NOT_FOUND, "Artifact or artifact version is not owned by project"
            )
        embedding_config_id = request.embedding_config_id
        if embedding_config_id is None:
            default_config = self.session.scalar(
                select(EmbeddingModelConfig).where(
                    EmbeddingModelConfig.project_id == project_id,
                    EmbeddingModelConfig.is_default.is_(True),
                    EmbeddingModelConfig.status == "active",
                )
            )
            if default_config is None:
                default_config = EmbeddingModelConfig(
                    project_id=project_id,
                    provider_key="local_mock",
                    model_name="deterministic-local",
                    dimensions=32,
                    task_mode="retrieval_document",
                    is_default=True,
                )
                self.session.add(default_config)
                self.session.flush()
            embedding_config_id = default_config.embedding_config_id
        chunk = self.session.scalar(
            select(KnowledgeChunk).where(
                KnowledgeChunk.project_id == project_id,
                KnowledgeChunk.artifact_version_id == request.artifact_version_id,
                KnowledgeChunk.chunk_key == f"{request.phase}-{request.chunk_index}",
            )
        )
        if chunk is None:
            chunk = KnowledgeChunk(
                project_id=project_id,
                change_id=request.change_id,
                phase=request.phase,
                artifact_id=request.artifact_id,
                artifact_version_id=request.artifact_version_id,
                artifact_type=artifact.artifact_type,
                title=artifact.artifact_key,
                chunk_key=f"{request.phase}-{request.chunk_index}",
                chunk_index=request.chunk_index,
                content=request.chunk_text,
                content_hash=request.content_hash,
            )
            self.session.add(chunk)
            self.session.flush()
        job = EmbeddingJob(
            project_id=project_id,
            change_id=request.change_id,
            phase=request.phase,
            artifact_id=request.artifact_id,
            artifact_version_id=request.artifact_version_id,
            knowledge_chunk_id=chunk.knowledge_chunk_id,
            embedding_config_id=embedding_config_id,
            chunk_index=request.chunk_index,
            status="pending",
            message="Canonical artifact and chunk persisted before provider execution.",
        )
        self.session.add(job)
        self.session.flush()
        return self._job_summary(job)

    def run_embedding_job(self, embedding_job_id: UUID) -> EmbeddingJobSummary:
        job = self.session.get(EmbeddingJob, embedding_job_id)
        if job is None:
            raise DomainError(EMBEDDING_STATUS_NOT_FOUND, "Embedding job does not exist")
        chunk = self.session.get(KnowledgeChunk, job.knowledge_chunk_id)
        if chunk is None:
            job.status = "failed"
            job.error_code = "KNOWLEDGE_CHUNK_NOT_FOUND"
            job.message = "Chunk disappeared; retry after repairing the job."
            self.session.flush()
            return self._job_summary(job)
        job.status = "running"
        job.attempts = (job.attempts or 0) + 1
        try:
            config = (
                self.session.get(EmbeddingModelConfig, job.embedding_config_id)
                if job.embedding_config_id
                else None
            )
            dimensions = config.dimensions if config and config.dimensions else 32
            vector = self._vectorize(config, chunk.content, dimensions)
            embedding = self.session.scalar(
                select(KnowledgeEmbedding).where(
                    KnowledgeEmbedding.knowledge_chunk_id == chunk.knowledge_chunk_id,
                    KnowledgeEmbedding.embedding_config_id == job.embedding_config_id,
                )
            )
            if embedding is None:
                embedding = KnowledgeEmbedding(
                    project_id=job.project_id,
                    knowledge_chunk_id=chunk.knowledge_chunk_id,
                    embedding_config_id=job.embedding_config_id,
                    embedding_vector=list(vector),
                    dimensions=len(vector),
                )
                self.session.add(embedding)
            else:
                embedding.embedding_vector = list(vector)
                embedding.dimensions = len(vector)
                embedding.status = "indexed"
                embedding.is_stale = False
                embedding.provider_error = None
            job.status = "indexed"
            job.message = "Embedding indexed."
            job.error_code = None
        except Exception as error:
            job.status = "failed"
            job.error_code = getattr(error, "error_code", "EMBEDDING_PROVIDER_FAILED")
            job.message = str(error)
            if chunk is not None:
                existing = self.session.scalar(
                    select(KnowledgeEmbedding).where(
                        KnowledgeEmbedding.knowledge_chunk_id == chunk.knowledge_chunk_id,
                        KnowledgeEmbedding.embedding_config_id == job.embedding_config_id,
                    )
                )
                if existing is not None:
                    existing.status = "failed"
                    existing.provider_error = str(error)
        self.session.flush()
        return self._job_summary(job)

    def mark_artifact_embeddings_stale(
        self, project_id: UUID, request: MarkArtifactEmbeddingsStaleInput
    ) -> EmbeddingStatusPackage:
        chunk_ids = select(KnowledgeChunk.knowledge_chunk_id).where(
            KnowledgeChunk.project_id == project_id,
            KnowledgeChunk.artifact_id == request.artifact_id,
        )
        if request.artifact_version_id is not None:
            chunk_ids = chunk_ids.where(
                KnowledgeChunk.artifact_version_id == request.artifact_version_id
            )
        self.session.execute(
            update(KnowledgeEmbedding)
            .where(
                KnowledgeEmbedding.project_id == project_id,
                KnowledgeEmbedding.knowledge_chunk_id.in_(chunk_ids),
            )
            .values(is_stale=True, status="stale", provider_error=request.reason)
        )
        self.session.execute(
            update(EmbeddingJob)
            .where(
                EmbeddingJob.project_id == project_id,
                EmbeddingJob.artifact_id == request.artifact_id,
            )
            .values(status="stale", message=request.reason)
        )
        return self.get_embedding_status(
            project_id,
            EmbeddingStatusInput(
                project_locator=request.project_locator,
                change_id=request.change_id,
                artifact_id=request.artifact_id,
                include_stale=True,
            ),
        )

    def search_knowledge(
        self, project_id: UUID, request: SearchKnowledgeInput
    ) -> KnowledgeSearchPackage:
        chunks = self._filtered_chunks(project_id, request)
        needle = request.search_text.casefold()
        results = []
        for chunk in chunks:
            haystack = f"{chunk.title or ''}\n{chunk.content}".casefold()
            if needle not in haystack:
                continue
            results.append(self._chunk_result(chunk, snippet=chunk.content[:240]))
            if len(results) >= request.limit:
                break
        return KnowledgeSearchPackage(tuple(results), self._filters(request, project_id), "text")

    def semantic_search_knowledge(
        self, project_id: UUID, request: SemanticSearchKnowledgeInput
    ) -> KnowledgeSearchPackage:
        chunks = self._filtered_chunks(project_id, request)
        embeddings = self.session.scalars(
            select(KnowledgeEmbedding).where(
                KnowledgeEmbedding.project_id == project_id,
                KnowledgeEmbedding.knowledge_chunk_id.in_(
                    [chunk.knowledge_chunk_id for chunk in chunks]
                ),
                KnowledgeEmbedding.status == "indexed",
                *(()
                  if request.include_stale
                  else (KnowledgeEmbedding.is_stale.is_(False),)),
            )
        ).all()
        configs = {
            config.embedding_config_id: config
            for config in self.session.scalars(
                select(EmbeddingModelConfig).where(
                    EmbeddingModelConfig.project_id == project_id,
                    EmbeddingModelConfig.embedding_config_id.in_(
                        {item.embedding_config_id for item in embeddings}
                    ),
                )
            )
        }
        ranked = sorted(
            (
                (
                    self._chunk_result(
                        self.session.get(KnowledgeChunk, item.knowledge_chunk_id),
                        score=cosine_similarity(query_vector, item.embedding_vector),
                        is_stale=item.is_stale,
                    ),
                    item,
                )
                for item in embeddings
                if item.embedding_config_id in configs
                for query_vector in (
                    self._vectorize(
                        configs[item.embedding_config_id],
                        request.search_text,
                        item.dimensions,
                    ),
                )
            ),
            key=lambda pair: pair[0].score or 0.0,
            reverse=True,
        )
        return KnowledgeSearchPackage(
            tuple(result for result, _ in ranked[: request.limit]),
            self._filters(request, project_id),
            "semantic",
        )

    def get_embedding_status(
        self, project_id: UUID, request: EmbeddingStatusInput
    ) -> EmbeddingStatusPackage:
        statement = select(EmbeddingJob).where(EmbeddingJob.project_id == project_id)
        if request.change_id is not None:
            statement = statement.where(EmbeddingJob.change_id == request.change_id)
        if request.artifact_id is not None:
            statement = statement.where(EmbeddingJob.artifact_id == request.artifact_id)
        if request.embedding_job_id is not None:
            statement = statement.where(EmbeddingJob.embedding_job_id == request.embedding_job_id)
        jobs = self.session.scalars(statement.order_by(EmbeddingJob.created_at)).all()
        if not jobs and request.embedding_job_id is not None:
            raise DomainError(EMBEDDING_STATUS_NOT_FOUND, "Embedding job does not exist")
        summaries = tuple(
            self._job_summary(job) for job in jobs if request.include_stale or job.status != "stale"
        )
        return EmbeddingStatusPackage(
            summaries,
            Counter(job.status for job in jobs),
            tuple(sorted({job.artifact_id for job in jobs if job.status == "stale"})),
        )

    def _filtered_chunks(self, project_id, request):
        statement = select(KnowledgeChunk).where(KnowledgeChunk.project_id == project_id)
        if request.change_id is not None:
            statement = statement.where(KnowledgeChunk.change_id == request.change_id)
        if request.artifact_types:
            statement = statement.where(KnowledgeChunk.artifact_type.in_(request.artifact_types))
        if request.phases:
            statement = statement.where(KnowledgeChunk.phase.in_(request.phases))
        chunks = list(self.session.scalars(statement.order_by(KnowledgeChunk.chunk_index)))
        if request.statuses:
            artifacts = {
                artifact.artifact_id: artifact.status
                for artifact in self.session.scalars(
                    select(Artifact).where(
                        Artifact.project_id == project_id,
                        Artifact.artifact_id.in_({chunk.artifact_id for chunk in chunks}),
                    )
                )
            }
            chunks = [
                chunk for chunk in chunks if artifacts.get(chunk.artifact_id) in request.statuses
            ]
        if request.tags:
            chunks = [chunk for chunk in chunks if set(request.tags).intersection(chunk.tags or [])]
        return chunks

    @staticmethod
    def _filters(request, project_id):
        return {
            "project_id": str(project_id),
            "change_id": str(request.change_id) if request.change_id else None,
            "artifact_types": request.artifact_types,
            "phases": request.phases,
            "statuses": request.statuses,
            "include_stale": getattr(request, "include_stale", None),
        }

    @staticmethod
    def _config_summary(config):
        return EmbeddingModelConfigSummary(
            config.embedding_config_id,
            config.provider_key,
            config.model_name,
            config.current_version,
            config.api_base_url,
            config.api_key_env_var,
            config.dimensions,
            config.task_mode,
            config.is_default,
            config.status,
        )

    @staticmethod
    def _job_summary(job):
        return EmbeddingJobSummary(
            job.embedding_job_id,
            job.artifact_id,
            job.artifact_version_id,
            job.status,
            job.chunk_index,
            job.current_version,
            job.change_id,
            job.phase,
            job.embedding_config_id,
            job.status == "stale",
            job.message,
        )

    def _vectorize(self, config, text: str, dimensions: int) -> tuple[float, ...]:
        if config is None:
            if self.embedding_provider is not deterministic_embedding:
                return tuple(self.embedding_provider(text, dimensions))
            raise DomainError("EMBEDDING_CONFIG_NOT_FOUND", "Embedding model config does not exist")
        if (config.provider_key, config.model_name) != (
            "local_mock",
            "deterministic-local",
        ):
            raise DomainError(
                "EMBEDDING_PROVIDER_UNSUPPORTED",
                f"Unsupported embedding provider/model: {config.provider_key}/{config.model_name}"
            )
        return tuple(self.embedding_provider(text, dimensions))

    def _chunk_result(self, chunk, *, snippet=None, score=None, is_stale=False):
        artifact = self.session.get(Artifact, chunk.artifact_id)
        version = self.session.get(ArtifactVersion, chunk.artifact_version_id)
        relations = self.session.scalars(
            select(Relation).where(
                Relation.project_id == chunk.project_id,
                (Relation.source_artifact_id == chunk.artifact_id)
                | (Relation.target_artifact_id == chunk.artifact_id),
                Relation.status == "active",
            )
        ).all()
        return KnowledgeSearchResult(
            chunk.artifact_id,
            chunk.artifact_type,
            artifact.status if artifact is not None else "unknown",
            version.version_number if version is not None else 0,
            chunk.title,
            chunk.phase,
            chunk.change_id,
            tuple(
                {
                    "relation_id": relation.relation_id,
                    "source_artifact_id": relation.source_artifact_id,
                    "target_artifact_id": relation.target_artifact_id,
                    "relation_type": relation.relation_type,
                    "status": relation.status,
                }
                for relation in relations
            ),
            snippet,
            score,
            is_stale,
            chunk.content_hash,
        )
