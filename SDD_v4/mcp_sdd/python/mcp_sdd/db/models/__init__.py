"""ORM model registry."""

from mcp_sdd.db.models.core import (
    Artifact,
    ArtifactVersion,
    AuditLog,
    Change,
    ChangePhase,
    HumanValidationEvent,
    IdempotencyRecord,
    Project,
    ProjectContext,
    Relation,
    TestingCapability,
)
from mcp_sdd.db.models.decisions import (
    ArchitectureDecision,
    DesignComponent,
    DesignConstraint,
    Risk,
)
from mcp_sdd.db.models.execution import ExecutionReceipt, ExecutionRun, FinalCandidate
from mcp_sdd.db.models.search import (
    EmbeddingJob,
    EmbeddingModelConfig,
    KnowledgeChunk,
    KnowledgeEmbedding,
)
from mcp_sdd.db.models.spec import (
    AcceptanceScenario,
    BusinessRule,
    ChangeProposal,
    NonGoal,
    OpenQuestion,
    Requirement,
    ScopeItem,
    Specification,
    UseCase,
)
from mcp_sdd.db.models.tasks import (
    ImplementationProgress,
    Subtask,
    Task,
    TaskContext,
    TaskDependency,
    TaskPlan,
    VerificationStep,
)
from mcp_sdd.db.models.verify import (
    ArchiveRecord,
    Evidence,
    Finding,
    VerificationReport,
)

__all__ = [
    "ExecutionRun", "ExecutionReceipt", "FinalCandidate",
    "ArchiveRecord",
    "Artifact",
    "ArtifactVersion",
    "AuditLog",
    "HumanValidationEvent",
    "ArchitectureDecision",
    "ChangePhase",
    "Change",
    "DesignComponent",
    "DesignConstraint",
    "Evidence",
    "Finding",
    "IdempotencyRecord",
    "Project",
    "ProjectContext",
    "Relation",
    "Risk",
    "TestingCapability",
    "AcceptanceScenario",
    "BusinessRule",
    "ChangeProposal",
    "NonGoal",
    "OpenQuestion",
    "Requirement",
    "ScopeItem",
    "Specification",
    "ImplementationProgress",
    "Subtask",
    "Task",
    "TaskContext",
    "TaskDependency",
    "TaskPlan",
    "VerificationStep",
    "VerificationReport",
    "UseCase",
    "EmbeddingJob",
    "EmbeddingModelConfig",
    "KnowledgeChunk",
    "KnowledgeEmbedding",
]

# Register test catalog metadata for migrations and schema inspection.
from mcp_sdd.db.models.verification_catalog import TestDefinition, TestRevision  # noqa: E402

__all__ += ["TestDefinition", "TestRevision"]

from mcp_sdd.db.models.verification_preparation import (  # noqa: E402
    TestPreparation,
    TestPreparationEvidence,
)

__all__ += ["TestPreparation", "TestPreparationEvidence"]
