"""Fenced, durable scheduler operations. Only the trusted host calls this module.

Every mutation locks the governed change first, just like the ordinary domain
repositories. An expired reservation is BLOCKED, never silently replayed.
"""

from __future__ import annotations

from datetime import timedelta
from uuid import UUID

from sqlalchemy import func, select

from mcp_sdd.db.models import (
    ExecutionReceipt,
    ExecutionRun,
    Specification,
    Task,
    TaskDependency,
    TaskPlan,
)
from mcp_sdd.db.repositories.design_task import SqlAlchemyDesignTaskRepository
from mcp_sdd.domain.core import DomainError
from mcp_sdd.domain.errors import VERSION_CONFLICT
from mcp_sdd.final_validation import final_validation_digest


def awaiting_final_acceptance(run, change):
    return bool(change.status != "archived" and run and run.status == "completed"
                and not run.active_task_id and run.events
                and run.events[-1]["action"] == "final_tests_verified")


class ExecutionService(SqlAlchemyDesignTaskRepository):
    _host_execution_authority = True

    def _now(self):
        return self.session.scalar(select(func.clock_timestamp()))

    def _run(self, project_id, change_id):
        self._lock_governed_change(project_id, change_id)
        run = self.session.scalar(
            select(ExecutionRun)
            .where(
                ExecutionRun.project_id == project_id,
                ExecutionRun.change_id == change_id,
            )
            .with_for_update()
        )
        if run is None:
            raise ValueError("No execution run for this change")
        return run

    def _event(self, run, action, **data):
        run.events = [*run.events, {"action": action, "at": self._now().isoformat(), **data}]
        self.session.flush()

    def view(self, run):
        return {
            "run_id": str(run.run_id),
            "status": run.status,
            "reason": run.reason,
            "workspace": run.workspace,
            "configuration_digest": run.configuration_digest,
            "snapshot_paths": run.snapshot_paths,
            "fence": run.fence,
            "attempts": run.attempts,
            "lease_until": run.lease_until.isoformat() if run.lease_until else None,
            "active_task_id": str(run.active_task_id) if run.active_task_id else None,
            "events": run.events,
        }

    def start(self, project_id, change_id, workspace, configuration_digest, snapshot_paths=None):
        self._require_current_requirement_approval(project_id, change_id)
        if not isinstance(workspace, str) or not workspace.startswith("/"):
            raise ValueError("Absolute workspace required")
        if (
            not isinstance(configuration_digest, str)
            or len(configuration_digest) != 64
            or any(c not in "0123456789abcdef" for c in configuration_digest)
        ):
            raise ValueError("Configuration SHA256 required")
        from pathlib import Path

        from mcp_sdd.db.models import Project

        workspace = str(Path(workspace).resolve(strict=True))
        from mcp_sdd.workspace_snapshot import normalize_snapshot_paths

        snapshot_paths = normalize_snapshot_paths(snapshot_paths)
        project = self.session.get(Project, project_id)
        if project is None or str(Path(project.local_path).resolve(strict=True)) != workspace:
            raise ValueError("The project workspace differs from the scheduler workspace")
        from mcp_sdd.planning import PlanningService, specification_digest

        specifications = self.session.scalars(
            select(Specification).where(
                Specification.project_id == project_id,
                Specification.change_id == change_id,
                Specification.status == "approved",
            )
        ).all()
        if not specifications:
            raise ValueError("No approved specification to execute")
        for spec in specifications:
            PlanningService(self.session).verify(
                project_id, change_id, spec.specification_id, specification_digest(spec)
            )
        run = self.session.scalar(select(ExecutionRun).where(ExecutionRun.change_id == change_id))
        if run is not None:
            if (
                run.workspace != workspace
                or run.configuration_digest != configuration_digest
                or run.snapshot_paths != snapshot_paths
            ):
                raise ValueError("Run configuration/workspace changed; reconciliation required")
            unfinished = self.session.scalar(
                select(Task.task_id)
                .where(
                    Task.project_id == project_id,
                    Task.change_id == change_id,
                    Task.status.not_in(["done", "rejected"]),
                )
                .limit(1)
            )
            if run.status == "completed" and unfinished is not None:
                run.status, run.reason = "running", None
                self._event(run, "continued_with_new_tasks")
            return self.view(run)
        run = ExecutionRun(
            project_id=project_id,
            change_id=change_id,
            workspace=workspace,
            configuration_digest=configuration_digest,
            snapshot_paths=snapshot_paths,
            status="running",
        )
        self.session.add(run)
        self.session.flush()
        self._event(run, "started")
        return self.view(run)

    def retry_pending(
        self, project_id, change_id, workspace=None, configuration_digest=None, snapshot_paths=None
    ):
        """Explicit host action; never adopts a live/expired reservation or reopens done tasks."""
        self._require_current_requirement_approval(project_id, change_id)
        run = self.session.scalar(
            select(ExecutionRun)
            .where(
                ExecutionRun.project_id == project_id,
                ExecutionRun.change_id == change_id,
            )
            .with_for_update()
        )
        if run and run.active_task_id:
            raise ValueError("Reservation exists; reconcile the interrupted run first")
        if run and configuration_digest is not None:
            from mcp_sdd.workspace_snapshot import normalize_snapshot_paths

            if (
                run.workspace != workspace
                or run.configuration_digest != configuration_digest
                or run.snapshot_paths != normalize_snapshot_paths(snapshot_paths)
            ):
                from mcp_sdd.recovery import RecoveryService
                from mcp_sdd.verification_preparation import TestPreparationService

                candidates = self.session.scalars(select(Task).where(
                    Task.project_id == project_id, Task.change_id == change_id,
                    Task.status.not_in(["rejected", "skipped"]),
                ).with_for_update()).all()
                done = next((t for t in candidates if t.status == "done"), None)
                initial_retry = (
                    run.status == "blocked" and not run.owner and not run.lease_until
                    and run.configuration_digest != configuration_digest
                    and any(t.status == "blocked" for t in candidates)
                    and all(t.status in {"ready", "blocked"} for t in candidates)
                    and not self.session.scalar(select(ExecutionReceipt.receipt_id).where(
                        ExecutionReceipt.run_id == run.run_id
                    ).limit(1))
                )
                if not initial_retry and (
                    not done or not TestPreparationService(self.session)._final_recheck_run(done)
                ):
                    raise ValueError("Run configuration/workspace changed; reconciliation required")
                # Validate each new preparation and the exact scope before advancing the fence.
                RecoveryService(self.session)._bind_revised_plan(
                    run, done or candidates[0],
                    dict(workspace=workspace, configuration_digest=configuration_digest,
                         snapshot_paths=snapshot_paths), final_retry=True
                )
        tasks = self.session.scalars(
            select(Task).where(
                Task.project_id == project_id,
                Task.change_id == change_id,
            )
        ).all()
        if any(t.status in {"in_progress", "pending_validation"} for t in tasks):
            raise ValueError("An active task must be reconciled before retrying")
        if any(t.status == "test_failed" for t in tasks):
            raise ValueError("A failed test requires a reviewed recovery revision")
        retried = []
        for task in tasks:
            if task.status == "blocked":
                self._set_task_status(task, "ready")
                task.current_version += 1
                self._flush_versioned(task)
                retried.append(str(task.task_id))
        if run and run.status == "blocked":
            run.status, run.reason = "running", None
            run.fence += 1
            self._event(run, "manual_retry", task_ids=retried)
        return {"retried_task_ids": retried}

    def _owned(self, project_id, change_id, owner, fence):
        run = self._run(project_id, change_id)
        if (
            run.owner != owner
            or run.fence != fence
            or run.lease_until is None
            or run.lease_until <= self._now()
            or run.status != "running"
        ):
            raise DomainError(VERSION_CONFLICT, "Reservation expired or superseded")
        self._require_current_requirement_approval(project_id, change_id)
        return run

    def _input_digest(self, task):
        from mcp_sdd.candidates import _json

        spec = self.session.get(Specification, task.specification_id)
        plan = self.session.get(TaskPlan, task.task_plan_id)
        dependencies = self.session.scalars(
            select(TaskDependency)
            .where(
                TaskDependency.project_id == task.project_id,
                TaskDependency.task_id == task.task_id,
            )
            .order_by(TaskDependency.task_dependency_id)
        ).all()
        data = []
        for item in (spec, plan, *dependencies):
            data.append(
                {column.name: _json(getattr(item, column.key)) for column in item.__table__.columns}
            )
        return final_validation_digest({"inputs": data})

    def acquire(self, project_id, change_id, owner):
        if not isinstance(owner, str) or not owner or len(owner) > 128:
            raise ValueError("Owner required")
        run = self._run(project_id, change_id)
        self._require_current_requirement_approval(project_id, change_id)
        if run.active_task_id is not None:
            if run.lease_until and run.lease_until > self._now():
                raise ValueError("Execution already reserved; another worker cannot adopt it")
            run.status, run.reason = "blocked", "EXPIRED_RESERVATION_REQUIRES_RECONCILIATION"
            self._event(run, "expired", task_id=str(run.active_task_id))
            return self.view(run)
        if run.status != "running":
            return self.view(run)
        tasks = list(
            self.session.scalars(
                select(Task)
                .where(
                    Task.project_id == project_id,
                    Task.change_id == change_id,
                )
                .order_by(Task.task_key, Task.task_id)
            )
        )
        plans = {
            p.task_plan_id: p
            for p in self.session.scalars(
                select(TaskPlan).where(
                    TaskPlan.project_id == project_id,
                    TaskPlan.change_id == change_id,
                )
            )
        }
        by_id = {t.task_id: t for t in tasks}
        deps = list(
            self.session.scalars(
                select(TaskDependency).where(
                    TaskDependency.project_id == project_id,
                    TaskDependency.task_id.in_(by_id),
                )
            )
        )
        from mcp_sdd.execution_contract import tasks_independent, validate_execution_contract

        specifications = {
            task.specification_id: self.session.get(Specification, task.specification_id)
            for task in tasks
        }
        for specification in specifications.values():
            if specification is not None:
                validate_execution_contract(specification.metadata_json)
                if tasks_independent(specification.metadata_json):
                    incompatible = [
                        dep
                        for dep in deps
                        if dep.task_id in by_id
                        and dep.depends_on_task_id in by_id
                        and by_id[dep.task_id].specification_id == specification.specification_id
                        and (
                            by_id[dep.depends_on_task_id].specification_id
                            == specification.specification_id
                        )
                    ]
                    if incompatible:
                        run.status, run.reason = "blocked", "TASKS_INDEPENDENT"
                        self._event(run, "blocked", reason=run.reason)
                        return self.view(run)
        # A legacy/unowned in-progress task requires reconciliation as well.
        if any(t.status in {"in_progress", "pending_validation"} for t in tasks):
            run.status, run.reason = "blocked", "UNOWNED_IN_PROGRESS_TASK"
            self._event(run, "blocked", reason=run.reason)
            return self.view(run)
        recovery = next(
            (e for e in reversed(run.events) if e["action"] == "recovery_approved"), None
        )
        if recovery:
            tasks.sort(key=lambda t: str(t.task_id) != recovery["task_id"])
        for task in tasks:
            plan = plans.get(task.task_plan_id)
            if task.status != "ready" or not plan or plan.status not in {"approved", "active"}:
                continue
            dependency_ids = [d.depends_on_task_id for d in deps if d.task_id == task.task_id]
            if any(d not in by_id or by_id[d].status != "done" for d in dependency_ids):
                continue
            specification = self.session.get(Specification, task.specification_id)
            if specification is None or specification.status != "approved":
                continue
            from mcp_sdd.planning import specification_digest

            pinned = plan.metadata_json.get("source_specification_digest")
            if pinned and pinned != specification_digest(specification):
                run.status, run.reason = "blocked", "SPECIFICATION_CHANGED_REPLAN_REQUIRED"
                self._event(run, "blocked", reason=run.reason)
                return self.view(run)
            from mcp_sdd.verification_preparation import TestPreparationService

            preparation = TestPreparationService(self.session).require_prepared(
                project_id, change_id, task.task_id, run.workspace, run.configuration_digest
            )
            self._set_task_status(task, "in_progress")
            task.current_version += 1
            until = self._now() + timedelta(seconds=120)
            run.owner, run.active_task_id, run.lease_until = owner, task.task_id, until
            run.fence += 1
            run.attempts += 1
            self._flush_versioned(task)
            self._event(
                run,
                "reserved",
                task_id=str(task.task_id),
                fence=run.fence,
                task_version=task.current_version,
                inputs_digest=self._input_digest(task),
                test_preparation_id=preparation["preparation_id"],
                test_preparation_generation=preparation["generation"],
            )
            current = self._mapping(task)
            if any(e["action"]=="recovery_revalidate" and e["task_id"]==str(task.task_id)
                   and e["revision"]==task.current_version-1 for e in run.events):
                current["revalidation_only"] = True
            if (recovery and recovery["task_id"] == str(task.task_id)
                    and recovery["revision"] == task.current_version - 1):
                current["recovery"] = {
                    key: recovery[key]
                    for key in ("diff", "receipt_id", "revision", "attempt", "correlation_id")
                }
                current["recovery"]["diagnosis"] = recovery["diagnosis"]["cause"]
            return {**self.view(run), "task": current}
        run.status = (
            "completed"
            if tasks and all(t.status in {"done", "rejected"} for t in tasks)
            else "blocked"
        )
        run.reason = None if run.status == "completed" else "NO_EXECUTABLE_TASK"
        self._event(run, run.status, reason=run.reason)
        return self.view(run)

    def renew(self, project_id, change_id, owner, fence):
        run = self._owned(project_id, change_id, owner, fence)
        run.lease_until = self._now() + timedelta(seconds=120)
        self.session.flush()
        return self.view(run)

    def submitted(self, project_id, change_id, owner, fence, task_version):
        """Persist the observable check phase before the host starts its checks."""
        run = self._owned(project_id, change_id, owner, fence)
        task = self._task(project_id, change_id, run.active_task_id)
        self._check_version(task.current_version, task_version)
        self._set_task_status(task, "pending_validation")
        task.current_version += 1
        self._flush_versioned(task)
        self._event(run, "pending_validation", task_id=str(task.task_id), fence=fence)
        return {**self.view(run), "task": self._mapping(task)}

    def finish(self, project_id, change_id, owner, fence, task_version, receipts):
        run = self._owned(project_id, change_id, owner, fence)
        task = self._task(project_id, change_id, run.active_task_id)
        self._check_version(task.current_version, task_version)
        if task.status != "pending_validation" or not isinstance(receipts, list) or not receipts:
            raise ValueError("An active task and host receipts are required")
        reserved = next(
            (
                event
                for event in reversed(run.events)
                if event["action"] == "reserved" and event["fence"] == fence
            ),
            None,
        )
        if reserved is None or reserved.get("inputs_digest") != self._input_digest(task):
            raise DomainError(VERSION_CONFLICT, "Specification, plan or dependencies changed")
        from mcp_sdd.verification_preparation import TestPreparationService

        preparation = TestPreparationService(self.session).require_prepared(
            project_id, change_id, task.task_id, run.workspace, run.configuration_digest
        )
        if reserved.get("test_preparation_id") != preparation["preparation_id"]:
            raise DomainError(VERSION_CONFLICT, "Test preparation changed during implementation")
        from mcp_sdd.db.models.verification_preparation import TestPreparationEvidence

        evidence = self.session.get(TestPreparationEvidence, UUID(preparation["preparation_id"]))
        from mcp_sdd.verification_catalog import TestCatalogService

        catalog = TestCatalogService(self.session).verify_change(project_id, change_id)
        task_revisions = {
            test["test_revision_id"]
            for entry in catalog["tasks"]
            if entry["task_id"] == str(task.task_id)
            for test in entry["tests"]
            if test["definition"].get("execution_stage", "task") == "task"
        }
        required_checks = {
            "test_" + artifact["test_revision_id"].replace("-", "")
            for artifact in evidence.content["artifacts"]
            if artifact["test_revision_id"] in task_revisions
        }
        supplied_checks = {r.get("checkId") for r in receipts if isinstance(r, dict)}
        if not required_checks <= supplied_checks:
            raise ValueError("Missing host receipts for prepared test revisions")
        check_ids = set()
        for receipt in receipts:
            if (
                not isinstance(receipt, dict)
                or receipt.get("taskId") != str(task.task_id)
                or receipt.get("outcome") != "passed"
                or receipt.get("exitCode") != 0
                or not receipt.get("workspaceSnapshotSha256")
                or receipt.get("workspace") != run.workspace
                or receipt.get("configurationDigest") != run.configuration_digest
                or receipt.get("snapshotPaths", []) != run.snapshot_paths
                or receipt.get("checkId") in check_ids
            ):
                raise ValueError("Invalid or unsuccessful trusted-host receipt")
            check_ids.add(receipt["checkId"])
            self.session.add(
                ExecutionReceipt(
                    receipt_id=UUID(receipt["runId"]),
                    run_id=run.run_id,
                    project_id=project_id,
                    change_id=change_id,
                    task_id=task.task_id,
                    fence=fence,
                    content=receipt,
                    digest=final_validation_digest(receipt),
                )
            )
        if run.snapshot_paths:
            from mcp_sdd.workspace_snapshot import workspace_digest

            if any(
                r["workspaceSnapshotSha256"] != workspace_digest(run.workspace, run.snapshot_paths)
                for r in receipts
            ):
                raise DomainError(VERSION_CONFLICT, "Code changed after host checks")
        self._set_task_status(task, "done")
        task.current_version += 1
        self._flush_versioned(task)
        self._event(run, "done", task_id=str(task.task_id), fence=fence,
                    receipt_ids=[r["runId"] for r in receipts])
        run.active_task_id, run.owner, run.lease_until = None, None, None
        self.session.flush()
        return self.view(run)

    def begin_final_checks(self, project_id, change_id):
        run = self._run(project_id, change_id)
        self._require_current_requirement_approval(project_id, change_id)
        if run.status != "completed" or run.active_task_id:
            raise ValueError("Final checks require completed implementation")
        run.fence += 1
        self._event(run, "final_tests_started", fence=run.fence)
        return self.view(run)

    def fail_final_checks(self, project_id, change_id, reason, receipts=None, fence=None):
        run = self._run(project_id, change_id)
        self._require_current_requirement_approval(project_id, change_id)
        if run.status != "completed" or run.active_task_id:
            raise ValueError("Final checks are not active")
        if fence is not None and run.fence != fence:
            raise ValueError("Stale final checks")
        if receipts:
            return self.final_checks(project_id, change_id, receipts, failed=True, fence=fence)
        run.status, run.reason = "blocked", str(reason)[:300]
        self._event(run, "final_tests_failed", reason=run.reason)
        return self.view(run)

    def final_checks(self, project_id, change_id, receipts, *, failed=False, fence=None):
        """All prepared task tests must pass together on the final code snapshot."""
        run = self._run(project_id, change_id)
        self._require_current_requirement_approval(project_id, change_id)
        if run.status != "completed" or run.active_task_id is not None:
            raise ValueError("Final checks require completed implementation")
        if (failed or fence is not None) and (
            run.fence != fence or run.events[-1]["action"] != "final_tests_started"
        ):
            raise ValueError("Stale final checks")
        if not isinstance(receipts, list) or not receipts:
            raise ValueError("Final host receipts required")
        failures = []
        from mcp_sdd.db.models.verification_preparation import TestPreparationEvidence
        from mcp_sdd.verification_preparation import TestPreparationService
        from mcp_sdd.workspace_snapshot import workspace_digest

        expected, preparations = set(), []
        tasks = self.session.scalars(
            select(Task).where(
                Task.project_id == project_id, Task.change_id == change_id, Task.status == "done"
            )
        ).all()
        for task in tasks:
            prepared = TestPreparationService(self.session).require_prepared(
                project_id, change_id, task.task_id, run.workspace, run.configuration_digest
            )
            preparations.append(prepared["preparation_id"])
            evidence = self.session.get(TestPreparationEvidence, UUID(prepared["preparation_id"]))
            for artifact in evidence.content["artifacts"]:
                expected.add(
                    (str(task.task_id), "test_" + artifact["test_revision_id"].replace("-", ""))
                )
        digest = workspace_digest(run.workspace, run.snapshot_paths)
        seen = set()
        for receipt in receipts:
            if not isinstance(receipt, dict):
                raise ValueError("Invalid final receipt")
            key = (receipt.get("taskId"), receipt.get("checkId"))
            if (
                key in seen
                or type(receipt.get("exitCode")) is not int
                or receipt.get("outcome") != ("failed" if receipt["exitCode"] else "passed")
                or receipt.get("signal") or receipt.get("brokerError")
                or receipt.get("outputTruncated")
                or receipt.get("workspace") != run.workspace
                or receipt.get("configurationDigest") != run.configuration_digest
                or receipt.get("snapshotPaths", []) != run.snapshot_paths
                or receipt.get("workspaceSnapshotSha256") != digest
                or key[0] not in {str(task.task_id) for task in tasks}
            ):
                raise ValueError("Invalid, duplicate or obsolete final receipt")
            seen.add(key)
            if receipt["outcome"] == "failed":
                failures.append(receipt)
        if failed != bool(failures):
            raise ValueError("Final result disagrees with host receipts")
        if not expected <= seen:
            raise ValueError("Missing final receipts for prepared test revisions")
        for receipt in receipts:
            self.session.add(
                ExecutionReceipt(
                    receipt_id=UUID(receipt["runId"]),
                    run_id=run.run_id,
                    project_id=project_id,
                    change_id=change_id,
                    task_id=UUID(receipt["taskId"]),
                    fence=run.fence,
                    content={**receipt, "phase": "final"},
                    digest=final_validation_digest({**receipt, "phase": "final"}),
                )
            )
        if failures:
            first = failures[0]
            task = next(t for t in tasks if str(t.task_id) == first["taskId"])
            run.status = "blocked"
            run.reason = f"Final check {first['checkId']}: failed · {task.task_key}"
            self._event(
                run, "final_tests_failed", reason=run.reason, phase="final",
                task_id=str(task.task_id), task_version=task.current_version,
                workspace_digest=digest, preparation_ids=sorted(preparations),
                all_receipt_ids=[r["runId"] for r in receipts],
                receipt_ids=[r["runId"] for r in failures if r["taskId"] == first["taskId"]],
            )
            state = self.view(run)
            if (first["taskId"], first["checkId"]) in expected:
                state["task"] = self._mapping(task)
            return state
        self._event(
            run,
            "final_tests_verified",
            workspace_digest=digest,
            preparation_ids=sorted(preparations),
            receipt_ids=sorted(receipt["runId"] for receipt in receipts),
        )
        return self.view(run)

    def stop(self, project_id, change_id, owner, fence, reason, failed_receipts=None):
        run = self._owned(project_id, change_id, owner, fence)
        task = self._task(project_id, change_id, run.active_task_id)
        failed_receipts = failed_receipts or []
        if failed_receipts:
            if task.status != "pending_validation":
                raise ValueError("Failed checks require a task awaiting validation")
            for receipt in failed_receipts:
                if (
                    receipt.get("taskId") != str(task.task_id)
                    or receipt.get("outcome") != "failed"
                    or receipt.get("exitCode") in (None, 0)
                    or receipt.get("workspace") != run.workspace
                    or receipt.get("configurationDigest") != run.configuration_digest
                    or receipt.get("snapshotPaths", []) != run.snapshot_paths
                ):
                    raise ValueError("Invalid failed host receipt")
                self.session.add(
                    ExecutionReceipt(
                        receipt_id=UUID(receipt["runId"]),
                        run_id=run.run_id,
                        project_id=project_id,
                        change_id=change_id,
                        task_id=task.task_id,
                        fence=fence,
                        content=receipt,
                        digest=final_validation_digest(receipt),
                    )
                )
        # Infrastructure/cancellation is not evidence that tests failed.
        self._set_task_status(task, "test_failed" if failed_receipts else "blocked")
        task.current_version += 1
        self._flush_versioned(task)
        run.status, run.reason = "blocked", str(reason)[:300]
        self._event(run, "blocked", task_id=str(task.task_id), reason=run.reason,
                    phase="execution", task_version=task.current_version,
                    receipt_ids=[r["runId"] for r in failed_receipts])
        run.active_task_id, run.owner, run.lease_until = None, None, None
        return self.view(run)

    def reconcile(self, project_id, change_id, expected_fence):
        run = self._run(project_id, change_id)
        if run.fence != expected_fence:
            raise DomainError(VERSION_CONFLICT, "Run changed during reconciliation")
        if run.lease_until and run.lease_until > self._now():
            raise ValueError("Cannot reconcile a live reservation")
        if run.active_task_id:
            task = self._task(project_id, change_id, run.active_task_id)
            if task.status in {"in_progress", "pending_validation"}:
                self._set_task_status(task, "blocked")
                task.current_version += 1
                self._flush_versioned(task)
        run.active_task_id, run.owner, run.lease_until = None, None, None
        run.status, run.reason = "running", None
        run.fence += 1
        self._event(run, "reconciled", fence=run.fence)
        return self.view(run)
