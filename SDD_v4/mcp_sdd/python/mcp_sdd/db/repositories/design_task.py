"""SQLAlchemy persistence for design and task tools."""

from __future__ import annotations

from datetime import date, datetime
from uuid import UUID

from sqlalchemy import select

from mcp_sdd.api.design_task_tools import (
    ArtifactSummary,
    DesignContext,
    TaskContextPackage,
    TaskDependencySummary,
    TaskSummary,
)
from mcp_sdd.db.models import (
    ArchitectureDecision,
    BusinessRule,
    DesignComponent,
    DesignConstraint,
    ExecutionRun,
    Finding,
    ImplementationProgress,
    Risk,
    Specification,
    Subtask,
    Task,
    TaskContext,
    TaskDependency,
    TaskPlan,
    VerificationStep,
)
from mcp_sdd.db.repositories.spec import SqlAlchemySpecRepository
from mcp_sdd.domain.core import (
    DomainError,
    FindingRef,
    TaskPlanRef,
    TaskRef,
    ensure_no_open_critical_findings,
    ensure_task_creation_prerequisites,
    ensure_task_plan_specification_approved,
    transition_task,
)
from mcp_sdd.domain.errors import (
    CROSS_PROJECT_RELATION_FORBIDDEN,
    TASK_CONTRACT_INCOMPLETE,
    TASK_NOT_FOUND,
    TASK_PLAN_NOT_FOUND,
)
from mcp_sdd.execution_contract import tasks_independent, validate_execution_contract


class SqlAlchemyDesignTaskRepository(SqlAlchemySpecRepository):
    """Concrete repository for decisions, design context, and executable tasks."""

    def create_architecture_decision(self, project_id, request):
        self._require_current_requirement_approval(project_id, request.change_id)
        item = ArchitectureDecision(
            project_id=project_id,
            change_id=request.change_id,
            **{
                key: request.values[key] for key in ("decision_key", "title", "context", "decision")
            },
        )
        item.consequences = request.values.get("consequences")
        item.status = request.values.get("status", "proposed")
        self.session.add(item)
        self.session.flush()
        return self._artifact_summary(
            item.architecture_decision_id, "architecture_decision", item.__dict__
        )

    def update_architecture_decision(self, project_id, request):
        self._require_current_requirement_approval(project_id, request.change_id)
        item = self.session.scalar(
            select(ArchitectureDecision).where(
                ArchitectureDecision.architecture_decision_id
                == request.values["architecture_decision_id"],
                ArchitectureDecision.project_id == project_id,
                ArchitectureDecision.change_id == request.change_id,
            )
        )
        if item is None:
            raise DomainError(TASK_NOT_FOUND, "Architecture decision does not exist")
        self._check_version(
            getattr(item, "current_version", 1), request.values.get("expected_version")
        )
        for field in ("title", "context", "decision", "consequences", "status"):
            if field in request.values:
                setattr(item, field, request.values[field])
        item.current_version += 1
        self.session.flush()
        return self._artifact_summary(
            item.architecture_decision_id, "architecture_decision", item.__dict__
        )

    def get_architecture_decision(self, project_id, change_id, architecture_decision_id):
        item = self.session.scalar(
            select(ArchitectureDecision).where(
                ArchitectureDecision.architecture_decision_id == architecture_decision_id,
                ArchitectureDecision.project_id == project_id,
                ArchitectureDecision.change_id == change_id,
            )
        )
        if item is None:
            raise DomainError(TASK_NOT_FOUND, "Architecture decision does not exist")
        return self._artifact_summary(
            item.architecture_decision_id, "architecture_decision", item.__dict__
        )

    def create_design_component(self, project_id, request):
        self._ensure_change(project_id, request.change_id)
        item = DesignComponent(
            project_id=project_id,
            change_id=request.change_id,
            component_key=request.values["component_key"],
            name=request.values["name"],
            responsibility=request.values["responsibility"],
            interfaces_json=request.values.get("interfaces", {}),
        )
        self.session.add(item)
        self.session.flush()
        return self._artifact_summary(item.design_component_id, "design_component", item.__dict__)

    def create_design_constraint(self, project_id, request):
        self._ensure_change(project_id, request.change_id)
        item = DesignConstraint(
            project_id=project_id,
            change_id=request.change_id,
            constraint_key=request.values["constraint_key"],
            description=request.values["description"],
            rationale=request.values.get("rationale"),
            enforcement_level=request.values.get("enforcement_level", 0),
        )
        self.session.add(item)
        self.session.flush()
        return self._artifact_summary(item.design_constraint_id, "design_constraint", item.__dict__)

    def record_risk(self, project_id, request):
        self._ensure_change(project_id, request.change_id)
        item = Risk(
            project_id=project_id,
            change_id=request.change_id,
            risk_key=request.values["risk_key"],
            description=request.values["description"],
            impact=request.values["impact"],
            likelihood=request.values.get("likelihood"),
            mitigation=request.values.get("mitigation"),
            status=request.values.get("status", "open"),
        )
        self.session.add(item)
        self.session.flush()
        return self._artifact_summary(item.risk_id, "risk", item.__dict__)

    def get_design_context(self, project_id, change_id):
        self._ensure_change(project_id, change_id)
        spec = self.get_spec_context(project_id, change_id)
        return DesignContext(
            proposal=spec.proposal,
            specifications=spec.specifications,
            business_rules=spec.business_rules,
            architecture_decisions=tuple(
                self._mapping(x)
                for x in self.session.scalars(
                    select(ArchitectureDecision).where(
                        ArchitectureDecision.project_id == project_id,
                        ArchitectureDecision.change_id == change_id,
                    )
                )
            ),
            design_components=tuple(
                self._mapping(x)
                for x in self.session.scalars(
                    select(DesignComponent).where(
                        DesignComponent.project_id == project_id,
                        DesignComponent.change_id == change_id,
                    )
                )
            ),
            design_constraints=tuple(
                self._mapping(x)
                for x in self.session.scalars(
                    select(DesignConstraint).where(
                        DesignConstraint.project_id == project_id,
                        DesignConstraint.change_id == change_id,
                    )
                )
            ),
            risks=tuple(
                self._mapping(x)
                for x in self.session.scalars(
                    select(Risk).where(Risk.project_id == project_id, Risk.change_id == change_id)
                )
            ),
        )

    def create_task_plan(self, project_id, request):
        self._require_current_requirement_approval(project_id, request.change_id)
        spec = self._spec(project_id, request.change_id, request.values["specification_id"])
        ensure_task_plan_specification_approved(self._spec_ref(spec))
        existing = self.session.scalar(
            select(TaskPlan.task_plan_id)
            .where(
                TaskPlan.project_id == project_id,
                TaskPlan.change_id == request.change_id,
                TaskPlan.specification_id == spec.specification_id,
                TaskPlan.status != "superseded",
            )
            .limit(1)
        )
        if existing is not None:
            raise DomainError(
                TASK_CONTRACT_INCOMPLETE,
                "Reuse the existing current task plan for this specification",
            )
        item = TaskPlan(
            project_id=project_id,
            change_id=request.change_id,
            specification_id=spec.specification_id,
            plan_key=request.values["plan_key"],
            title=request.values["title"],
            objective=request.values["objective"],
            status=request.values.get("status", "draft"),
            current_version=1,
        )
        self.session.add(item)
        self.session.flush()
        return self._artifact_summary(item.task_plan_id, "task_plan", self._mapping(item))

    def get_task_plan(self, project_id, change_id, task_plan_id):
        item = self._task_plan(project_id, change_id, task_plan_id)
        return self._artifact_summary(item.task_plan_id, "task_plan", self._mapping(item))

    def list_task_plans(self, project_id, change_id, specification_id):
        self._spec(project_id, change_id, specification_id)
        return tuple(
            self._artifact_summary(item.task_plan_id, "task_plan", self._mapping(item))
            for item in self.session.scalars(
                select(TaskPlan)
                .where(
                    TaskPlan.project_id == project_id,
                    TaskPlan.change_id == change_id,
                    TaskPlan.specification_id == specification_id,
                )
                .order_by(TaskPlan.plan_key)
            )
        )

    def list_tasks_for_specification(self, project_id, change_id, specification_id):
        self._spec(project_id, change_id, specification_id)
        return tuple(
            self._artifact_summary(item.task_id, "task", self._mapping(item))
            for item in self.session.scalars(
                select(Task)
                .where(
                    Task.project_id == project_id,
                    Task.change_id == change_id,
                    Task.specification_id == specification_id,
                )
                .order_by(Task.task_key)
            )
        )

    def get_task(self, project_id, change_id, task_id):
        item = self._task(project_id, change_id, task_id)
        return self._artifact_summary(item.task_id, "task", self._mapping(item))

    def create_task(self, project_id, request):
        self._require_current_requirement_approval(project_id, request.change_id)
        plan = self._task_plan(project_id, request.change_id, request.values["task_plan_id"])
        spec = self._spec(project_id, request.change_id, request.values["specification_id"])
        ensure_task_creation_prerequisites(self._plan_ref(plan), self._spec_ref(spec))
        values = request.values
        status = values.get("status", "draft")
        if status not in {"draft", "ready"}:
            raise DomainError(TASK_CONTRACT_INCOMPLETE, "New tasks must be unstarted")
        if status == "ready":
            self._ensure_contract(values)
        item = Task(
            project_id=project_id,
            change_id=request.change_id,
            task_plan_id=plan.task_plan_id,
            specification_id=spec.specification_id,
            task_key=values["task_key"],
            title=values["title"],
            objective=values["objective"],
            status=status,
            current_version=1,
            input_artifacts=list(values["input_artifacts"]),
            expected_outputs=list(values["expected_outputs"]),
            acceptance_checks=list(values["acceptance_checks"]),
            traceability=list(values["traceability"]),
            in_scope=list(values.get("in_scope", ())),
            out_of_scope=list(values.get("out_of_scope", ())),
            required_skills=list(values.get("required_skills", ())),
            implementation_notes=values.get("implementation_notes"),
            failure_handling=list(values.get("failure_handling", ())),
            code_examples=list(values.get("code_examples", ())),
        )
        self.session.add(item)
        self.session.flush()
        return self._artifact_summary(item.task_id, "task", self._mapping(item))

    _host_execution_authority = False

    def update_task(self, project_id, request):
        self._require_current_requirement_approval(project_id, request.change_id)
        item = self._task(project_id, request.change_id, request.values["task_id"])
        self._ensure_task_not_reserved(item)
        expected = request.values.get("expected_version")
        self._check_version(item.current_version, expected)
        values = request.values
        plan = self._task_plan(
            project_id, request.change_id, values.get("task_plan_id", item.task_plan_id)
        )
        spec = self._spec(
            project_id, request.change_id, values.get("specification_id", item.specification_id)
        )
        ensure_task_creation_prerequisites(self._plan_ref(plan), self._spec_ref(spec))
        if plan.specification_id != spec.specification_id:
            raise DomainError(TASK_PLAN_NOT_FOUND, "Task plan and specification must match")
        item.task_plan_id, item.specification_id = plan.task_plan_id, spec.specification_id
        for field in (
            "task_key",
            "title",
            "objective",
            "input_artifacts",
            "expected_outputs",
            "in_scope",
            "out_of_scope",
            "required_skills",
            "implementation_notes",
            "acceptance_checks",
            "failure_handling",
            "traceability",
            "code_examples",
        ):
            if field in values:
                value = values[field]
                setattr(
                    item,
                    field,
                    list(value)
                    if field
                    in {
                        "input_artifacts",
                        "expected_outputs",
                        "in_scope",
                        "out_of_scope",
                        "required_skills",
                        "acceptance_checks",
                        "failure_handling",
                        "traceability",
                        "code_examples",
                    }
                    else value,
                )
        if "status" in request.values:
            self._set_task_status(item, request.values["status"])
        if item.status == "ready":
            self._ensure_contract(self._mapping(item))
        item.current_version += 1
        self._flush_versioned(item)
        return self._artifact_summary(item.task_id, "task", self._mapping(item))

    def delete_task(self, project_id, request):
        self._require_current_requirement_approval(project_id, request.change_id)
        item = self._task(project_id, request.change_id, request.values["task_id"])
        self._ensure_task_not_reserved(item)
        self._check_version(item.current_version, request.values["expected_version"])
        result = self._artifact_summary(item.task_id, "task", self._mapping(item))
        self.session.delete(item)
        self._flush_versioned(item)
        return result

    def create_subtask(self, project_id, request):
        task = self._task(project_id, request.change_id, request.values["task_id"])
        values = request.values
        item = Subtask(
            project_id=project_id,
            task_id=task.task_id,
            subtask_key=values["subtask_key"],
            title=values["title"],
            objective=values["objective"],
            status=values.get("status", "draft"),
            position=values.get("position", 0),
        )
        self.session.add(item)
        self.session.flush()
        return self._artifact_summary(item.subtask_id, "subtask", self._mapping(item))

    def create_task_dependency(self, project_id, request):
        self._require_current_requirement_approval(project_id, request.change_id)
        first = self._task(project_id, request.change_id, request.values["task_id"])
        second = self._task(project_id, request.change_id, request.values["depends_on_task_id"])
        self._ensure_task_not_reserved(first)
        if first.project_id != second.project_id:
            raise DomainError(CROSS_PROJECT_RELATION_FORBIDDEN)
        if first.specification_id == second.specification_id:
            spec = self.session.get(Specification, first.specification_id)
            if spec is None:
                raise ValueError("Task specification not found")
            validate_execution_contract(spec.metadata_json)
            if tasks_independent(spec.metadata_json):
                raise ValueError(
                    "TASKS_INDEPENDENT: implementation task dependencies are forbidden"
                )
        existing = self.session.scalar(
            select(TaskDependency)
            .where(
                TaskDependency.project_id == project_id,
                TaskDependency.task_id == first.task_id,
                TaskDependency.depends_on_task_id == second.task_id,
            )
            .order_by(TaskDependency.task_dependency_id)
            .limit(1)
        )
        if existing is not None:
            return self._artifact_summary(
                existing.task_dependency_id, "task_dependency", self._mapping(existing)
            )
        item = TaskDependency(
            project_id=project_id,
            task_id=first.task_id,
            depends_on_task_id=second.task_id,
            dependency_type=request.values.get("dependency_type", "blocks"),
            reason=request.values.get("reason"),
        )
        self.session.add(item)
        self.session.flush()
        return self._artifact_summary(
            item.task_dependency_id, "task_dependency", self._mapping(item)
        )

    def create_verification_step(self, project_id, request):
        task = self._task(project_id, request.change_id, request.values["task_id"])
        values = request.values
        item = VerificationStep(
            project_id=project_id,
            task_id=task.task_id,
            step_key=values["step_key"],
            description=values["description"],
            command=values.get("command"),
            expected_result=values["expected_result"],
            status=values.get("status", "pending"),
        )
        self.session.add(item)
        self.session.flush()
        return self._artifact_summary(
            item.verification_step_id, "verification_step", self._mapping(item)
        )

    def list_tasks(self, project_id, change_id, task_plan_id):
        self._task_plan(project_id, change_id, task_plan_id)
        return tuple(
            self._task_summary(item)
            for item in self.session.scalars(
                select(Task)
                .where(
                    Task.project_id == project_id,
                    Task.change_id == change_id,
                    Task.task_plan_id == task_plan_id,
                )
                .order_by(Task.created_at, Task.task_id)
            )
        )

    def list_task_dependencies(self, project_id, change_id, task_plan_id):
        self._task_plan(project_id, change_id, task_plan_id)
        tasks = [
            item.task_id
            for item in self.session.scalars(
                select(Task).where(
                    Task.project_id == project_id,
                    Task.change_id == change_id,
                    Task.task_plan_id == task_plan_id,
                )
            )
        ]
        return tuple(
            TaskDependencySummary(
                task_id=item.task_id,
                depends_on_task_id=item.depends_on_task_id,
                depends_on_status=self.session.get(Task, item.depends_on_task_id).status,
                dependency_type=item.dependency_type,
                reason=item.reason,
            )
            for item in self.session.scalars(
                select(TaskDependency).where(
                    TaskDependency.project_id == project_id, TaskDependency.task_id.in_(tasks)
                )
            )
        )

    def get_task_context(self, project_id, change_id, task_id):
        task = self._task(project_id, change_id, task_id)
        spec = self._spec(project_id, change_id, task.specification_id)
        rules = self.session.scalars(
            select(BusinessRule).where(
                BusinessRule.project_id == project_id,
                BusinessRule.specification_id == spec.specification_id,
            )
        )
        decisions = self.session.scalars(
            select(ArchitectureDecision).where(
                ArchitectureDecision.project_id == project_id,
                ArchitectureDecision.change_id == change_id,
            )
        )
        steps = self.session.scalars(
            select(VerificationStep).where(
                VerificationStep.project_id == project_id, VerificationStep.task_id == task_id
            )
        )
        contexts = self.session.scalars(
            select(TaskContext)
            .where(TaskContext.project_id == project_id, TaskContext.task_id == task_id)
            .order_by(TaskContext.position)
        )
        return TaskContextPackage(
            task=self._mapping(task),
            specification=self._mapping(spec),
            business_rules=tuple(self._mapping(item) for item in rules),
            acceptance_checks=tuple(task.acceptance_checks),
            architecture_decisions=tuple(self._mapping(item) for item in decisions),
            verification_steps=tuple(self._mapping(item) for item in steps),
            task_contexts=tuple(self._mapping(item) for item in contexts),
        )

    def update_task_status(self, project_id, request):
        self._require_current_requirement_approval(project_id, request.change_id)
        item = self._task(project_id, request.change_id, request.task_id)
        self._check_version(item.current_version, request.expected_version)
        if request.status in {"rejected", "skipped"}:
            if not request.rejection_reason or not request.rejection_reason.strip():
                raise DomainError(
                    TASK_CONTRACT_INCOMPLETE, "Explain why the task is no longer necessary"
                )
            item.rejection_reason = request.rejection_reason.strip()
        self._set_task_status(item, request.status)
        item.current_version += 1
        self._flush_versioned(item)
        return self._artifact_summary(item.task_id, "task", self._mapping(item))

    def record_implementation_progress(self, project_id, request):
        task = self._task(project_id, request.change_id, request.values["task_id"])
        item = ImplementationProgress(
            project_id=project_id,
            change_id=request.change_id,
            task_id=task.task_id,
            status=request.values["status"],
            summary=request.values["summary"],
            notes_json=request.values.get("notes", {}),
            evidence_json=request.values.get("evidence", {}),
        )
        self.session.add(item)
        self.session.flush()
        return self._artifact_summary(
            item.implementation_progress_id, "implementation_progress", self._mapping(item)
        )

    def _ensure_task_not_reserved(self, item):
        run = self.session.scalar(
            select(ExecutionRun).where(
                ExecutionRun.project_id == item.project_id,
                ExecutionRun.change_id == item.change_id,
                ExecutionRun.active_task_id == item.task_id,
            )
        )
        if run is not None:
            raise DomainError(TASK_CONTRACT_INCOMPLETE, "Task is reserved by the trusted host")

    def _task_plan(self, project_id, change_id, task_plan_id):
        item = self.session.scalar(
            select(TaskPlan).where(
                TaskPlan.project_id == project_id,
                TaskPlan.change_id == change_id,
                TaskPlan.task_plan_id == task_plan_id,
            )
        )
        if item is None:
            raise DomainError(TASK_PLAN_NOT_FOUND)
        return item

    def _task(self, project_id, change_id, task_id):
        item = self.session.scalar(
            select(Task).where(
                Task.project_id == project_id, Task.change_id == change_id, Task.task_id == task_id
            )
        )
        if item is None:
            raise DomainError(TASK_NOT_FOUND)
        return item

    def _spec_ref(self, item):
        from mcp_sdd.domain.core import SpecificationRef

        return SpecificationRef(
            item.specification_id,
            item.project_id,
            item.change_id,
            item.status,
            item.current_version,
        )

    def _plan_ref(self, item):
        return TaskPlanRef(
            item.task_plan_id,
            item.project_id,
            item.change_id,
            item.specification_id,
            item.status,
            item.current_version,
        )

    def _set_task_status(self, item, status):
        if not self._host_execution_authority:
            self._ensure_task_not_reserved(item)
            if status in {"pending_validation", "done", "test_failed"}:
                raise DomainError(
                    TASK_CONTRACT_INCOMPLETE, "Only trusted host checks may validate tasks"
                )
        if status in {"rejected", "skipped"} and not item.rejection_reason:
            raise DomainError(
                TASK_CONTRACT_INCOMPLETE, "Rejection requires a no-longer-necessary rationale"
            )
        if status == "done":
            findings = self.session.scalars(
                select(Finding).where(
                    Finding.project_id == item.project_id,
                    Finding.change_id == item.change_id,
                    Finding.task_id == item.task_id,
                    Finding.status == "open",
                )
            ).all()
            ensure_no_open_critical_findings(
                [
                    FindingRef(
                        finding_id=finding.finding_id,
                        project_id=finding.project_id,
                        change_id=finding.change_id,
                        task_id=finding.task_id,
                        severity=finding.severity,
                        status=finding.status,
                    )
                    for finding in findings
                ],
                project_id=item.project_id,
                change_id=item.change_id,
                task_id=item.task_id,
            )
        transition = transition_task(
            TaskRef(
                item.task_id,
                item.project_id,
                item.change_id,
                item.status,
                item.input_artifacts,
                item.expected_outputs,
                item.acceptance_checks,
                item.traceability,
                item.current_version,
            ),
            status,
        )
        item.status = transition.status

    @staticmethod
    def _ensure_contract(values):
        if (
            not values.get("input_artifacts")
            or not values.get("expected_outputs")
            or not values.get("acceptance_checks")
            or not values.get("traceability")
        ):
            raise DomainError(TASK_CONTRACT_INCOMPLETE)

    @staticmethod
    def _mapping(item):
        ignored = {"_sa_instance_state"}
        return {
            key: SqlAlchemyDesignTaskRepository._json_value(value)
            for key, value in item.__dict__.items()
            if key not in ignored
        }

    def _artifact_summary(self, artifact_id, artifact_type, value):
        return ArtifactSummary(
            artifact_id=artifact_id,
            artifact_type=artifact_type,
            current_version=int(value.get("current_version", 1)),
            summary=self._mapping_value(value),
        )

    @staticmethod
    def _mapping_value(value):
        if isinstance(value, dict):
            return {
                key: SqlAlchemyDesignTaskRepository._json_value(val)
                for key, val in value.items()
                if not key.startswith("_")
            }
        return {}

    @staticmethod
    def _json_value(value):
        if isinstance(value, UUID):
            return str(value)
        if isinstance(value, (datetime, date)):
            return value.isoformat()
        if isinstance(value, dict):
            return {
                str(key): SqlAlchemyDesignTaskRepository._json_value(val)
                for key, val in value.items()
            }
        if isinstance(value, (list, tuple)):
            return [SqlAlchemyDesignTaskRepository._json_value(item) for item in value]
        return value

    @staticmethod
    def _task_summary(item):
        return TaskSummary(
            task_id=item.task_id,
            task_key=item.task_key,
            title=item.title,
            objective=item.objective,
            status=item.status,
            task_plan_id=item.task_plan_id,
            specification_id=item.specification_id,
            input_artifacts=tuple(item.input_artifacts),
            expected_outputs=tuple(item.expected_outputs),
            acceptance_checks=tuple(item.acceptance_checks),
            traceability=tuple(item.traceability),
            current_version=item.current_version,
        )
