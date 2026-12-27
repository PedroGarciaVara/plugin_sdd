"""Host-only recovery. The immutable test contract is never edited by the investigator."""

from uuid import UUID

from sqlalchemy import select

from mcp_sdd.db.models import ExecutionReceipt, Specification, Task, TaskPlan
from mcp_sdd.execution import ExecutionService
from mcp_sdd.final_validation import final_validation_digest
from mcp_sdd.planning import PlanningService, specification_digest
from mcp_sdd.verification_catalog import TestCatalogService


def compatible(task, receipt, diagnosis, test=None):
    proposal = diagnosis.get("proposal")
    if not isinstance(proposal, dict):
        return False
    reference = proposal.get("acceptance_reference")
    return (
        diagnosis.get("scope") == "in_scope"
        and type(diagnosis.get("confidence")) in (float, int)
        and 0.8 <= diagnosis["confidence"] <= 1
        and isinstance(diagnosis.get("cause"), str)
        and bool(diagnosis["cause"].strip())
        and isinstance(diagnosis.get("evidence"), list)
        and isinstance(diagnosis.get("revalidation_checks"), list)
        and receipt["runId"] in diagnosis.get("evidence", [])
        and receipt["checkId"] in diagnosis.get("revalidation_checks", [])
        and reference in task.acceptance_checks
        and (not test or reference in test["definition"]["acceptance_checks"])
        and (
            (
                diagnosis.get("cause_category") == "implementation"
                and proposal.get("task_field") == "implementation_notes"
                and proposal.get("replacement") in [item["path"] for item in task.expected_outputs]
            )
            or (
                test is not None
                and diagnosis.get("cause_category") == "test"
                and proposal.get("task_field") == "test_artifact"
                and proposal.get("replacement") == test["test_revision_id"]
            )
        )
    )


class RecoveryService(ExecutionService):
    def refresh(self, project_id, change_id, data):
        """Reproduce a prior failure against the current sealed catalog before diagnosis."""
        from mcp_sdd.verification_preparation import TestPreparationService
        from mcp_sdd.workspace_snapshot import normalize_snapshot_paths, workspace_digest

        run = self._run(project_id, change_id)
        task = self._task(project_id, change_id, UUID(data["task_id"]))
        if (
            run.status != "blocked"
            or run.active_task_id
            or task.status != "test_failed"
            or task.current_version != data["expected_version"]
        ):
            raise ValueError("RECOVERY_STALE_TASK")
        spec = self.session.get(Specification, task.specification_id)
        PlanningService(self.session).verify(
            project_id, change_id, spec.specification_id, specification_digest(spec)
        )
        prepared = TestPreparationService(self.session).require_prepared(
            project_id, change_id, task.task_id, data["workspace"], data["configuration_digest"]
        )
        catalog = TestCatalogService(self.session).verify_change(project_id, change_id)
        required = {
            "test_" + test["test_revision_id"].replace("-", "")
            for row in catalog["tasks"]
            if row["task_id"] == str(task.task_id)
            for test in row["tests"]
            if test["definition"].get("execution_stage", "task") == "task"
        }
        paths = normalize_snapshot_paths(data["snapshot_paths"])
        digest = workspace_digest(run.workspace, paths)
        receipts = data["receipts"]
        checks = {r["checkId"] for r in receipts}
        if (
            not receipts
            or not required <= checks
            or len(checks) != len(receipts)
            or checks != set(data["check_ids"])
            or run.workspace != data["workspace"]
            or any(c.startswith("test_") and c not in required for c in checks)
        ):
            raise ValueError("RECOVERY_CHECK_SET_CHANGED")
        failed = []
        for r in receipts:
            if (
                r.get("taskId") != str(task.task_id)
                or r.get("workspace") != run.workspace
                or r.get("configurationDigest") != data["configuration_digest"]
                or r.get("workspaceSnapshotSha256") != digest
                or r.get("snapshotPaths", []) != paths
                or r.get("signal")
                or r.get("outputTruncated")
                or r.get("brokerError")
                or type(r.get("exitCode")) is not int
                or r.get("outcome") != ("passed" if r["exitCode"] == 0 else "failed")
            ):
                raise ValueError("RECOVERY_INCONCLUSIVE")
            if r["outcome"] == "failed":
                failed.append(r)
        self._bind_revised_plan(run, task, data, rechecked=True)
        run.fence += 1
        for r in receipts:
            self.session.add(
                ExecutionReceipt(
                    receipt_id=UUID(r["runId"]),
                    run_id=run.run_id,
                    task_id=task.task_id,
                    project_id=project_id,
                    change_id=change_id,
                    fence=run.fence,
                    content=r,
                    digest=final_validation_digest(r),
                )
            )
        self._event(
            run,
            "recovery_rechecked",
            task_id=str(task.task_id),
            task_version=task.current_version,
            preparation_id=prepared["preparation_id"],
            fence=run.fence,
            correlation_id=data["correlation_id"],
            receipt_ids=[r["runId"] for r in receipts],
            failed_check_ids=[r["checkId"] for r in failed],
        )
        if failed:
            run.reason = "Check " + failed[0]["checkId"] + ": failed"
            self._event(
                run,
                "blocked",
                task_id=str(task.task_id),
                task_version=task.current_version,
                reason=run.reason,
                phase="recheck",
                receipt_ids=[r["runId"] for r in failed],
            )
            return {"status": "failed", "receipt_id": failed[0]["runId"]}
        # Green probes never certify completion. Acquire, submit and finish still run.
        self._set_task_status(task, "ready")
        task.current_version += 1
        self._flush_versioned(task)
        run.status, run.reason = "running", None
        self._event(
            run, "recovery_revalidate", task_id=str(task.task_id), revision=task.current_version
        )
        return {"status": "revalidate"}

    def recover(self, project_id, change_id, data, *, decide):
        run = self._run(project_id, change_id)
        task = self._task(project_id, change_id, UUID(data["task_id"]))
        final = task.status == "done"
        if (
            run.status != "blocked"
            or run.active_task_id
            or task.status not in {"test_failed", "done"}
            or task.current_version != data["expected_version"]
        ):
            raise ValueError("Recovery requires the current failed task and idle blocked run")
        spec = self.session.get(Specification, task.specification_id)
        PlanningService(self.session).verify(
            project_id, change_id, spec.specification_id, specification_digest(spec)
        )
        catalog = TestCatalogService(self.session).verify_change(project_id, change_id)
        tests = {
            "test_" + test["test_revision_id"].replace("-", ""): test
            for row in catalog["tasks"]
            if row["task_id"] == str(task.task_id)
            for test in row["tests"]
            if final or test["definition"].get("execution_stage", "task") == "task"
        }
        events = [e for e in run.events if e.get("task_id") == str(task.task_id)]
        failure_action = "final_tests_failed" if final else "blocked"
        last_failure = next((e for e in reversed(events) if e["action"] == failure_action), None)
        if final:
            from mcp_sdd.workspace_snapshot import workspace_digest

            if (
                not last_failure
                or last_failure.get("phase") != "final"
                or last_failure.get("workspace_digest")
                != workspace_digest(run.workspace, run.snapshot_paths)
                or events[-1]["action"] != ("recovery_started" if decide else failure_action)
            ):
                raise ValueError("RECOVERY_RECHECK_REQUIRED")
        ids = (last_failure or {}).get("receipt_ids", [])
        if not ids or (data.get("receipt_id") and data["receipt_id"] != ids[0]):
            raise ValueError("RECOVERY_RECHECK_REQUIRED")
        source = self.session.scalar(
            select(ExecutionReceipt).where(
                ExecutionReceipt.receipt_id == UUID(ids[0]),
                ExecutionReceipt.run_id == run.run_id,
                ExecutionReceipt.task_id == task.task_id,
                ExecutionReceipt.fence == run.fence,
            )
        )
        if (
            not source
            or source.digest != final_validation_digest(source.content)
            or source.content.get("outcome") != "failed"
            or source.content.get("taskId") != str(task.task_id)
            or source.content.get("runId") != str(source.receipt_id)
            or source.content.get("exitCode") in (None, 0)
            or source.content.get("signal")
            or source.content.get("outputTruncated")
            or source.content.get("phase", "execution") != ("final" if final else "execution")
        ):
            raise ValueError("RECOVERY_INCONCLUSIVE: no verified failed execution")
        receipt = source.content
        correlation = str(UUID(data["correlation_id"]))
        manual = data.get("manual") is True
        test = tests.get(receipt["checkId"])
        if receipt["checkId"].startswith("test_") and not test:
            raise ValueError("RECOVERY_RECHECK_REQUIRED")
        if (
            not last_failure
            or last_failure.get("task_version", task.current_version) != task.current_version
        ):
            raise ValueError("Failed receipt does not match the current revision")
        related = {}
        if len(ids) > 1:
            for other in self.session.scalars(
                select(ExecutionReceipt).where(
                    ExecutionReceipt.run_id == run.run_id,
                    ExecutionReceipt.task_id == task.task_id,
                    ExecutionReceipt.fence == run.fence,
                    ExecutionReceipt.receipt_id.in_([UUID(v) for v in ids[1:]]),
                )
            ):
                row = other.content
                if (
                    row.get("outcome") != "failed"
                    or row.get("exitCode") in (None, 0)
                    or row.get("signal")
                    or row.get("outputTruncated")
                    or other.digest != final_validation_digest(row)
                    or row.get("runId") != str(other.receipt_id)
                    or row.get("workspaceSnapshotSha256") != receipt.get("workspaceSnapshotSha256")
                ):
                    raise ValueError("RECOVERY_INCONCLUSIVE")
                related[row["runId"]] = row
        previous = [
            e for e in events if e["action"] in {"recovery_approved", "recovery_test_approved"}
        ]
        context = dict(
            task_id=str(task.task_id),
            task_version=task.current_version,
            receipt_id=receipt["runId"],
            check_id=receipt["checkId"],
            run_id=str(run.run_id),
            correlation_id=correlation,
            manual=manual,
            phase="final" if final else "execution",
            host_session_id=data.get("host_session_id"),
            attempt=len(previous) + 1,
        )
        if not decide:
            limit = data.get("max_attempts")
            if not manual and (
                type(limit) is not int or not 1 <= limit <= 10 or len(previous) >= limit
            ):
                self._event(run, "recovery_exhausted", **context)
                return {"status": "recovery_exhausted"}
            for event in events:
                if event["action"] == "recovery_started" and (
                    event["correlation_id"] == correlation
                    or (event["receipt_id"] == receipt["runId"] and not manual)
                ):
                    return {"status": "duplicate"}
            self._event(run, "recovery_started", **context)
            return {
                "status": "investigate",
                "receipt": receipt,
                "task": {
                    **self._mapping(task),
                    "failed_test": test,
                    "failure_ids": ids,
                    "related_failures": [
                        {
                            "receipt_id": r["runId"],
                            "check_id": r["checkId"],
                            "error": r.get("stderr", "")[-800:],
                            "test_revision_id": tests[r["checkId"]]["test_revision_id"],
                            "criteria": tests[r["checkId"]]["definition"]["acceptance_checks"],
                        }
                        for r in related.values()
                        if r["checkId"] in tests
                    ],
                },
                "run_id": str(run.run_id),
                "attempt": len(previous) + 1,
            }
        if (
            not events
            or events[-1]["action"] != "recovery_started"
            or any(events[-1].get(k) != v for k, v in context.items())
        ):
            raise ValueError("Recovery superseded or already decided")
        diagnosis = data["diagnosis"]
        context.update(
            diagnosis=diagnosis,
            investigator_session_id=data.get("session_id"),
            policy="host-recovery-v1",
        )
        if (final and diagnosis.get("cause_category") != "test") or not compatible(
            task, receipt, diagnosis, test
        ):
            self._event(run, "rejected_out_of_scope", **context)
            return {"status": "rejected_out_of_scope"}
        # Only existing output and criterion are selectable. Never execute agent prose.
        proposal = diagnosis["proposal"]
        diff = {
            "output": proposal["replacement"],
            "criterion": proposal["acceptance_reference"],
            "failed_check": receipt["checkId"],
        }
        if not manual and any(
            e["diff"] == diff and e["diagnosis"]["cause"] == diagnosis["cause"] for e in previous
        ):
            self._event(run, "recovery_repeated", **context)
            return {"status": "recovery_repeated"}
        if diagnosis["cause_category"] == "test":
            from mcp_sdd.verification_preparation import TestPreparationService

            prepared = TestPreparationService(self.session).require_prepared(
                project_id, change_id, task.task_id, run.workspace, run.configuration_digest
            )
            repairs = {test["test_revision_id"]: diagnosis["cause"]}
            for item in diagnosis.get("additional_repairs", []):
                extra = related.get(item["receipt_id"])
                revision = tests.get(extra["checkId"]) if extra else None
                if (
                    not revision
                    or revision["test_revision_id"] in repairs
                    or item["receipt_id"] not in diagnosis["evidence"]
                    or extra["checkId"] not in diagnosis["revalidation_checks"]
                    or item["acceptance_reference"]
                    not in revision["definition"]["acceptance_checks"]
                    or not item["cause"].strip()
                ):
                    self._event(run, "rejected_out_of_scope", **context)
                    return {"status": "rejected_out_of_scope"}
                repairs[revision["test_revision_id"]] = item["cause"]
            self._event(
                run,
                "recovery_test_approved",
                **context,
                diff=diff,
                generation=prepared["generation"],
                preparation_id=prepared["preparation_id"],
                test_revision_id=test["test_revision_id"],
                repairs=repairs,
            )
            return {"status": "regenerate", "diff": diff}
        if data.get("configuration_digest"):
            self._bind_revised_plan(run, task, data)
        before = self._mapping(task)
        self._set_task_status(task, "ready")
        task.current_version += 1
        self._flush_versioned(task)
        run.status, run.reason = "running", None
        run.fence += 1
        self._event(
            run,
            "recovery_approved",
            **context,
            before=before,
            diff=diff,
            revision=task.current_version,
        )
        return {"status": "approved", "revision": task.current_version, "diff": diff}

    def _bind_revised_plan(self, run, task, data, *, rechecked=False, final_retry=False):
        """One migration per amendment. Require fresh preparations for every active task."""
        from mcp_sdd.verification_preparation import TestPreparationService
        from mcp_sdd.workspace_snapshot import normalize_snapshot_paths

        paths = normalize_snapshot_paths(data["snapshot_paths"])
        config = data["configuration_digest"]
        if run.workspace != data["workspace"]:
            raise ValueError("Workspace changed")
        if paths == run.snapshot_paths and config == run.configuration_digest:
            return
        plan = self.session.get(TaskPlan, task.task_plan_id)
        digest = plan.metadata_json.get("source_specification_digest")
        old_tests = f"tests/sdd/{task.task_id}/"
        regenerated = (
            config == run.configuration_digest
            and {p for p in paths if not p.startswith(old_tests)}
            == {p for p in run.snapshot_paths if not p.startswith(old_tests)}
            and any(
                e["action"] == "recovery_test_approved"
                and e["task_id"] == str(task.task_id)
                and e["task_version"] == task.current_version
                for e in run.events
            )
        )
        previously_bound = any(
            e["action"] == "plan_rebound" and e.get("amendment_digest") == digest
            for e in run.events
        )
        # A release invalidates preparation certificates even on the same approved plan.
        # Only a fresh host recheck can bind the replacement certificates.
        verified_upgrade = (
            rechecked and run.status == "blocked" and not run.active_task_id
            and not run.owner and not run.lease_until and task.status == "test_failed"
            and config != run.configuration_digest and bool(digest)
        )
        reconfigure = final_retry or verified_upgrade or (
            not regenerated and previously_bound and rechecked and bool(digest)
        )
        if (
            not regenerated
            and not reconfigure
            and (not plan.metadata_json.get("revisions") or previously_bound)
        ):
            raise ValueError("Run configuration changed; reconciliation required")
        required = set()
        inputs = set()
        previous = set(run.snapshot_paths)
        for item in self.session.scalars(
            select(Task).where(
                Task.change_id == run.change_id, Task.status.not_in(["rejected", "skipped"])
            )
        ):
            prepared = TestPreparationService(self.session).require_prepared(
                run.project_id, run.change_id, item.task_id, run.workspace, config
            )
            prefix = f"tests/sdd/{item.task_id}/"
            previous = {
                path
                for path in previous
                if not (path.startswith(prefix) and path.removeprefix(prefix).isdigit())
            }
            inputs.update(a["path"] for a in item.input_artifacts if a.get("path"))
            required.add(prepared["artifact_directory"])
            required.update(o["path"] for o in item.expected_outputs)
        if reconfigure:
            approved = previous | required | inputs
            roots = {p for p in approved if not any(p.startswith(q + "/") for q in approved)}
            if set(paths) != roots:
                raise ValueError("Rechecked snapshot differs from approved paths")
        if not all(any(x == path or x.startswith(path + "/") for path in paths) for x in required):
            raise ValueError("Revised snapshot is missing mandatory paths")
        self._event(
            run,
            "plan_rebound",
            reason=(
                "rechecked_configuration"
                if reconfigure
                else "test_repair"
                if regenerated
                else "amendment"
            ),
            amendment_digest=digest,
            previous_configuration=run.configuration_digest,
            previous_paths=run.snapshot_paths,
        )
        run.configuration_digest, run.snapshot_paths = config, paths
