"""SQLAlchemy persistence for automatic spec/plan approvals."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import select

from mcp_sdd.api.governance_tools import GovernanceInput
from mcp_sdd.db.models import Specification, TaskPlan
from mcp_sdd.db.repositories.design_task import SqlAlchemyDesignTaskRepository
from mcp_sdd.domain.core import DomainError
from mcp_sdd.domain.errors import (
    HUMAN_VALIDATION_REQUIRED,
    SPECIFICATION_NOT_FOUND,
    TASK_PLAN_NOT_FOUND,
)


class SqlAlchemyGovernanceRepository(SqlAlchemyDesignTaskRepository):
    """Project/change-scoped repository for auditable governance operations."""

    def approve_specification(self, project_id: UUID, request: GovernanceInput):
        self._require_current_requirement_approval(project_id, request.change_id)
        specification = self.session.scalar(
            select(Specification).where(
                Specification.project_id == project_id,
                Specification.change_id == request.change_id,
                Specification.specification_id == request.values["specification_id"],
            )
        )
        if specification is None:
            raise DomainError(SPECIFICATION_NOT_FOUND)
        if not specification.metadata_json.get("requirement_ids"):
            raise DomainError("REQUIREMENT_NOT_FOUND", "Specification must trace a requirement")
        self._apply_spec_status(
            specification, "approved", request.values.get("expected_version"), bump_on_same=False
        )
        self.session.flush()
        return self._artifact_summary(
            specification.specification_id,
            "specification",
            {
                "specification_id": str(specification.specification_id),
                "spec_key": specification.spec_key,
                "title": specification.title,
                "status": specification.status,
                "current_version": specification.current_version,
            },
        )

    def approve_task_plan(self, project_id: UUID, request: GovernanceInput):
        self._require_current_requirement_approval(project_id, request.change_id)
        plan = self.session.scalar(
            select(TaskPlan).where(
                TaskPlan.project_id == project_id,
                TaskPlan.change_id == request.change_id,
                TaskPlan.task_plan_id == request.values["task_plan_id"],
            )
        )
        if plan is None:
            raise DomainError(TASK_PLAN_NOT_FOUND)
        specification = self._spec(project_id, request.change_id, plan.specification_id)
        if specification.status != "approved":
            raise DomainError("SPECIFICATION_NOT_APPROVED")
        self._check_version(plan.current_version, request.values.get("expected_version"))
        if plan.status != "approved":
            plan.status = "approved"
            plan.current_version += 1
        self.session.flush()
        return self._artifact_summary(
            plan.task_plan_id,
            "task_plan",
            {
                "task_plan_id": str(plan.task_plan_id),
                "plan_key": plan.plan_key,
                "title": plan.title,
                "status": plan.status,
                "current_version": plan.current_version,
            },
        )

    def create_amendment(self, project_id: UUID, request: GovernanceInput):
        raise DomainError(HUMAN_VALIDATION_REQUIRED, "Approve the new requirement first")
