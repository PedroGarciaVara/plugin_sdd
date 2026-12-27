"""Trusted verification of persisted plans. No human approval is recorded here."""

from pathlib import PurePosixPath, PureWindowsPath
from uuid import UUID

from sqlalchemy import select

from mcp_sdd.candidates import _json
from mcp_sdd.db.models import Specification, Task, TaskDependency, TaskPlan
from mcp_sdd.db.repositories.governance import SqlAlchemyGovernanceRepository
from mcp_sdd.domain.core import DomainError
from mcp_sdd.domain.errors import VERSION_CONFLICT
from mcp_sdd.execution_contract import tasks_independent, validate_execution_contract
from mcp_sdd.final_validation import final_validation_digest


def specification_digest(spec):
    return final_validation_digest(
        {column.name: _json(getattr(spec, column.key)) for column in spec.__table__.columns}
    )


def expected_final_test_count(spec):
    contract = validate_execution_contract(spec.metadata_json)
    count = contract.get("expected_final_test_count")
    if count is not None and (type(count) is not int or not 0 <= count <= 100):
        raise ValueError("Invalid expected_final_test_count in specification execution contract")
    if count and contract.get("task_tests_only") is True:
        raise ValueError("Final test count conflicts with task_tests_only")
    return count


class PlanningService(SqlAlchemyGovernanceRepository):
    def specification(self, project_id, change_id, specification_id):
        self._require_current_requirement_approval(project_id, change_id)
        spec = self.session.scalar(
            select(Specification).where(
                Specification.project_id == project_id,
                Specification.change_id == change_id,
                Specification.specification_id == UUID(str(specification_id)),
            )
        )
        if spec is None:
            raise ValueError("Specification does not belong to this project/change")
        expected_final_test_count(spec)
        return spec

    def verify(self, project_id, change_id, specification_id, expected_digest):
        spec = self.specification(project_id, change_id, specification_id)
        if spec.status != "approved" or specification_digest(spec) != expected_digest:
            raise DomainError(VERSION_CONFLICT, "Specification changed during planning")
        plans = self.session.scalars(
            select(TaskPlan).where(
                TaskPlan.project_id == project_id,
                TaskPlan.change_id == change_id,
                TaskPlan.specification_id == spec.specification_id,
                TaskPlan.status != "superseded",
            )
        ).all()
        if len(plans) != 1:
            states = ", ".join(
                f"{plan.plan_key}={plan.status}" for plan in plans
            ) or "none"
            raise ValueError(
                "Expected exactly one current plan for the specification; "
                f"found {len(plans)} ({states})"
            )
        if plans[0].status not in {"approved", "active"}:
            raise ValueError(
                "The current plan must pass automatic approval before task "
                f"verification; found status={plans[0].status}"
            )
        plan = plans[0]
        tasks = self.session.scalars(
            select(Task).where(
                Task.project_id == project_id,
                Task.change_id == change_id,
                Task.task_plan_id == plan.task_plan_id,
            )
        ).all()
        if not tasks:
            raise ValueError("A plan without atomic tasks is not executable")
        contract = validate_execution_contract(spec.metadata_json)
        expected_count = contract.get("expected_task_count")
        if expected_count is not None:
            if type(expected_count) is not int or expected_count < 1:
                raise ValueError("Invalid expected_task_count in specification execution contract")
            if len(tasks) != expected_count:
                raise ValueError(
                    "TASK_COUNT_MISMATCH: plan violates specification execution contract"
                )
        for task in tasks:
            if task.specification_id != spec.specification_id:
                raise ValueError("Task belongs to another specification")
            if not all(
                (
                    task.objective.strip(),
                    task.input_artifacts,
                    task.expected_outputs,
                    task.acceptance_checks,
                    task.traceability,
                )
            ):
                raise ValueError(
                    "Atomic tasks require objective, inputs, outputs, checks and traceability"
                )
            for output in task.expected_outputs:
                path = output.get("path") if isinstance(output, dict) else None
                if not isinstance(path, str) or not path or path != path.strip():
                    raise ValueError(
                        "TASK_OUTPUT_PATH_REQUIRED: every implementation output needs path"
                    )
                parts = path.split("/")
                if (
                    PurePosixPath(path).is_absolute()
                    or bool(PureWindowsPath(path).drive)
                    or any(part in {"", ".", "..", ".git"} for part in parts)
                    or any(char in path for char in ("\\", "\x00", "\n", "\r"))
                ):
                    raise ValueError("TASK_OUTPUT_PATH_INVALID: relative workspace paths required")
            if task.status == "draft":
                raise ValueError("Tasks must be ready before starting the scheduler")
        all_tasks = {
            t.task_id: t
            for t in self.session.scalars(
                select(Task).where(
                    Task.project_id == project_id,
                    Task.change_id == change_id,
                )
            )
        }
        graph = {key: [] for key in all_tasks}
        for dep in self.session.scalars(
            select(TaskDependency).where(
                TaskDependency.project_id == project_id,
                TaskDependency.task_id.in_(all_tasks),
            )
        ):
            if dep.depends_on_task_id not in all_tasks:
                raise ValueError("Dependency is outside this change")
            if (
                tasks_independent(spec.metadata_json)
                and dep.task_id in all_tasks
                and dep.depends_on_task_id in all_tasks
                and all_tasks[dep.task_id].specification_id == spec.specification_id
                and all_tasks[dep.depends_on_task_id].specification_id == spec.specification_id
            ):
                raise ValueError(
                    "TASKS_INDEPENDENT: implementation task dependencies are forbidden"
                )
            graph[dep.task_id].append(dep.depends_on_task_id)
        visiting, visited = set(), set()

        def visit(key):
            if key in visiting:
                raise ValueError("Task dependency cycle")
            if key in visited:
                return
            visiting.add(key)
            for other in graph[key]:
                visit(other)
            visiting.remove(key)
            visited.add(key)

        for key in graph:
            visit(key)
        pinned = plan.metadata_json.get("source_specification_digest")
        if pinned and pinned != expected_digest:
            raise DomainError(VERSION_CONFLICT, "The plan describes an older specification")
        if not pinned:
            plan.metadata_json = {
                **plan.metadata_json,
                "source_specification_digest": expected_digest,
            }
            plan.current_version += 1
            self.session.flush()
        return {
            "specification_id": str(spec.specification_id),
            "specification_digest": expected_digest,
            "task_plan_id": str(plan.task_plan_id),
            "task_ids": [str(t.task_id) for t in tasks],
        }

    def revise_plan(
        self,
        project_id,
        change_id,
        specification_id,
        *,
        expected_digest,
        plan_version,
        prior_digest,
        task_id,
        task_version,
        outputs,
        criteria,
    ):
        """Add coverage for an approved amendment, with an atomic catalog rollover."""
        from mcp_sdd.db.models import ExecutionRun
        from mcp_sdd.db.models.verification_preparation import TestPreparation
        from mcp_sdd.verification_catalog import TestCatalogService

        spec = self.specification(project_id, change_id, specification_id)
        if (
            spec.status != "approved"
            or specification_digest(spec) != expected_digest
            or not spec.metadata_json.get("amendment")
            or expected_digest == prior_digest
        ):
            raise ValueError("An approved current amendment is required")
        plan = self.session.scalars(
            select(TaskPlan)
            .where(
                TaskPlan.specification_id == spec.specification_id,
                TaskPlan.project_id == project_id,
                TaskPlan.change_id == change_id,
                TaskPlan.status.in_(["approved", "active"]),
            )
            .with_for_update()
        ).one()
        if (
            plan.current_version != plan_version
            or plan.metadata_json.get("source_specification_digest") != prior_digest
        ):
            raise ValueError("Plan changed; refresh before revising")
        tasks = list(
            self.session.scalars(
                select(Task).where(Task.task_plan_id == plan.task_plan_id).with_for_update()
            )
        )
        target = next(t for t in tasks if t.task_id == task_id)
        run = self.session.scalar(select(ExecutionRun).where(ExecutionRun.change_id == change_id))
        if (
            target.current_version != task_version
            or target.status not in {"ready", "blocked", "test_failed"}
            or (run and (run.active_task_id or run.status != "blocked"))
            or any(t.status in {"in_progress", "pending_validation"} for t in tasks)
            or self.session.scalar(
                select(TestPreparation.preparation_id)
                .where(
                    TestPreparation.task_id.in_([t.task_id for t in tasks]),
                    TestPreparation.status == "generating",
                )
                .limit(1)
            )
        ):
            raise ValueError("Cannot amend a changed or busy plan")
        lines = {
            line.split()[0]: line
            for line in spec.text_markdown.splitlines()
            if line.startswith("AC-")
        }
        if not criteria or not set(criteria) <= lines.keys():
            raise ValueError("Use exact approved criterion identifiers")
        history = {
            "version": plan.current_version,
            "digest": prior_digest,
            "objective": plan.objective,
            "task": {col.name: _json(getattr(target, col.key)) for col in target.__table__.columns},
        }
        plan.metadata_json = {
            **plan.metadata_json,
            "source_specification_digest": expected_digest,
            "revisions": [*plan.metadata_json.get("revisions", []), history],
            "revalidate_tasks": [str(t.task_id) for t in tasks if t.status == "done"],
        }
        addition = (
            " · " + spec.metadata_json["amendment"]["amendment_id"] + ": " + ", ".join(criteria)
        )
        plan.objective += addition
        target.objective += addition
        target.expected_outputs = [*target.expected_outputs, *({"path": path} for path in outputs)]
        target.acceptance_checks = [*target.acceptance_checks, *(lines[key] for key in criteria)]
        target.traceability = [
            *target.traceability,
            *({"ref": key, "type": "spec_acceptance_criteria"} for key in criteria),
        ]
        self.session.flush()
        self.verify(project_id, change_id, specification_id, expected_digest)
        catalog = TestCatalogService(self.session)
        for task in tasks:
            latest = {
                row["test_id"]: row for row in catalog.list(project_id, change_id, task.task_id)
            }
            for row in latest.values():
                definition = dict(row["definition"])
                if definition["specification_digest"] != prior_digest:
                    raise ValueError("Catalog changed before revision")
                for key in (
                    "specification_id",
                    "specification_digest",
                    "specification_version",
                    "task_contract_digest",
                ):
                    definition.pop(key)
                catalog.propose(
                    project_id,
                    change_id,
                    task.task_id,
                    test_key=row["test_key"],
                    expected_revision=row["revision"],
                    request_key="plan:" + expected_digest,
                    definition=definition,
                )
        for key, procedure in criteria.items():
            catalog.propose(
                project_id,
                change_id,
                target.task_id,
                test_key="amendment-" + key,
                expected_revision=0,
                request_key="plan:" + expected_digest,
                definition={
                    "description": lines[key],
                    "expected_result": lines[key],
                    "mode": "script",
                    "procedure": procedure,
                    "acceptance_checks": [lines[key]],
                },
            )
        return catalog.verify_change(project_id, change_id, spec.specification_id)
