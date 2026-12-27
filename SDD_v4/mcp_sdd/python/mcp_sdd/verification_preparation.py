"""Fenced test preparation authority. Never exported as an MCP tool.

The caller is the trusted editor host, owns the transaction and supplies observed
runner receipts. Agents can author tests but cannot call acquire/seal or claim
readiness. Catalog validity, physical artifacts and initial execution are checked
separately. No task status is advanced by this service.
"""

import hashlib
import json
from datetime import timedelta
from pathlib import Path
from uuid import UUID

from sqlalchemy import exists, func, select

from mcp_sdd.db.models import Project, Specification, Task, TaskDependency
from mcp_sdd.db.models.verification_preparation import TestPreparation, TestPreparationEvidence
from mcp_sdd.db.repositories.core import SqlAlchemyCoreRepository
from mcp_sdd.execution_contract import tasks_independent, validate_execution_contract
from mcp_sdd.verification_catalog import TestCatalogService, _digest, _text

LEASE_SECONDS = 120
MAX_ARTIFACT_BYTES = 512_000


def _sha(value):
    if not isinstance(value, str) or len(value) != 64 or set(value) - set("0123456789abcdef"):
        raise ValueError("SHA256 required")
    return value


def _artifact_bytes(workspace, path, prefix):
    """Strict lexical scope and lstat on every component; never follow symlinks."""
    import stat

    if (
        not isinstance(path, str)
        or not path.startswith(prefix + "/")
        or "\\" in path
        or ":" in path
        or any(ord(c) < 32 for c in path)
        or any(part in {"", ".", ".."} for part in path.split("/"))
    ):
        raise ValueError("Test artifact path outside reserved directory")
    import os

    directory = os.open(workspace, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        parts = path.split("/")
        for component in parts[:-1]:
            child = os.open(
                component, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=directory
            )
            os.close(directory)
            directory = child
        descriptor = os.open(parts[-1], os.O_RDONLY | os.O_NOFOLLOW, dir_fd=directory)
        with os.fdopen(descriptor, "rb") as handle:
            before = os.fstat(handle.fileno())
            if not stat.S_ISREG(before.st_mode) or before.st_size > MAX_ARTIFACT_BYTES:
                raise ValueError("Invalid test artifact type or size")
            data = handle.read(MAX_ARTIFACT_BYTES + 1)
            after = os.fstat(handle.fileno())
            if (
                len(data) > MAX_ARTIFACT_BYTES
                or before.st_mtime_ns != after.st_mtime_ns
                or before.st_ctime_ns != after.st_ctime_ns
                or before.st_size != after.st_size
            ):
                raise ValueError("Test artifact changed while hashing")
            return data
    except OSError as exc:
        raise ValueError("Test artifact missing, inaccessible or symlink") from exc
    finally:
        os.close(directory)


def artifact_digest(workspace, path, prefix):
    return hashlib.sha256(_artifact_bytes(workspace, path, prefix)).hexdigest()


def validate_html_manifest(data, outputs):
    if len(data) > 32768:
        raise ValueError("HTML test manifest too large")
    try:
        manifest = json.loads(data)
    except (ValueError, UnicodeError) as exc:
        raise ValueError("Invalid HTML test manifest") from exc
    if (
        not isinstance(manifest, dict)
        or set(manifest) != {"version", "target", "assertions"}
        or type(manifest["version"]) is not int
        or manifest["version"] != 1
    ):
        raise ValueError("Invalid HTML test manifest schema")
    target = manifest["target"]
    if (
        not isinstance(target, str)
        or not target.endswith(".html")
        or any(c in target for c in ["\\", ":", "\0", "\n", "\r"])
        or any(part in {"", ".", "..", ".git"} for part in target.split("/"))
        or not any(target == path or target.startswith(path + "/") for path in outputs)
    ):
        raise ValueError("Unauthorized HTML target")
    assertions = manifest["assertions"]
    if not isinstance(assertions, list) or not 1 <= len(assertions) <= 32:
        raise ValueError("HTML test requires assertions")
    for assertion in assertions:
        if not isinstance(assertion, dict):
            raise ValueError("Invalid HTML assertion")
        kind = assertion.get("type")
        if not isinstance(kind, str):
            raise ValueError("Invalid HTML assertion type")
        if kind in {"text", "title"}:
            if (
                set(assertion) != {"type", "value"}
                or not isinstance(assertion["value"], str)
                or not assertion["value"].strip()
                or len(assertion["value"]) > (4000 if kind == "text" else 512)
            ):
                raise ValueError("Invalid HTML text assertion")
        elif kind in {"visible", "count"}:
            keys = {"type", "selector"} | ({"expected"} if kind == "count" else set())
            if (
                set(assertion) != keys
                or not isinstance(assertion.get("selector"), str)
                or not 1 <= len(assertion["selector"]) <= 256
            ):
                raise ValueError("Invalid HTML selector assertion")
            if kind == "count" and (
                type(assertion["expected"]) is not int or not 0 <= assertion["expected"] <= 10000
            ):
                raise ValueError("Invalid HTML count assertion")
        else:
            raise ValueError("Unknown HTML assertion")


class TestPreparationService:
    __test__ = False

    def __init__(self, session):
        self.session = session

    def _now(self):
        return self.session.scalar(select(func.clock_timestamp()))

    def _scope(self, project_id, change_id, task_id):
        repository = SqlAlchemyCoreRepository(self.session)
        repository._require_current_requirement_approval(project_id, change_id)
        return TestCatalogService(self.session)._task(project_id, change_id, task_id, lock=True)

    def _catalog(self, project_id, change_id, task):
        result = TestCatalogService(self.session).verify_change(
            project_id, change_id, task.specification_id
        )
        tests = next(row["tests"] for row in result["tasks"] if row["task_id"] == str(task.task_id))
        tests = sorted(tests, key=lambda test: test["test_id"])
        revisions = [
            {
                "test_id": row["test_id"],
                "test_revision_id": row["test_revision_id"],
                "digest": row["digest"],
            }
            for row in tests
        ]
        return tests, revisions, _digest(revisions)

    def _latest(self, task_id):
        return self.session.scalar(
            select(TestPreparation)
            .where(TestPreparation.task_id == task_id)
            .order_by(TestPreparation.generation.desc())
            .limit(1)
        )

    def _workspace(self, project_id, workspace):
        project = self.session.get(Project, project_id)
        if not isinstance(workspace, str) or not Path(workspace).is_absolute():
            raise ValueError("Absolute workspace required")
        canonical = str(Path(workspace).resolve(strict=True))
        if project is None or canonical != str(Path(project.local_path).resolve(strict=True)):
            raise ValueError("Project preparation workspace mismatch")
        return canonical

    def view(self, row, *, status=None):
        return {
            "preparation_id": str(row.preparation_id),
            "task_id": str(row.task_id),
            "generation": row.generation,
            "status": status or row.status,
            "owner": row.owner,
            "lease_until": row.lease_until.isoformat(),
            "workspace": row.workspace,
            "configuration_digest": row.configuration_digest,
            "catalog_digest": row.catalog_digest,
            "revisions": row.revisions,
            "artifact_directory": f"tests/sdd/{row.task_id}/{row.generation}",
            "reason": row.reason,
        }

    def _final_recheck_run(self, task):
        from mcp_sdd.db.models import ExecutionRun

        if task.status != "done":
            return None
        run = self.session.scalar(select(ExecutionRun).where(
            ExecutionRun.project_id == task.project_id, ExecutionRun.change_id == task.change_id
        ))
        from mcp_sdd.db.models import Change
        from mcp_sdd.execution import awaiting_final_acceptance

        if awaiting_final_acceptance(run, self.session.get(Change, task.change_id)):
            return run
        if not run or run.status != "blocked" or run.active_task_id:
            return None
        # A host upgrade during a failed task also invalidates sibling certificates.
        # Only replay their sealed bytes, never reopen completed implementation work.
        from mcp_sdd.db.models import TaskPlan
        plan = self.session.get(TaskPlan, task.task_plan_id)
        if (plan and str(task.task_id) not in plan.metadata_json.get("revalidate_tasks", [])
                and not run.owner and not run.lease_until and self.session.scalar(
            select(Task.task_id).where(
                Task.project_id == task.project_id, Task.change_id == task.change_id,
                Task.status.in_(["test_failed", "blocked"]),
            ).limit(1)
        )):
            return run
        last = next((e for e in reversed(run.events)
                     if e["action"] in {"final_tests_failed", "final_tests_verified",
                                        "manual_retry", "reserved"}), None)
        return run if last and last["action"] == "final_tests_failed" else None

    def _final_baseline(self, task, digest, workspace):
        run = self._final_recheck_run(task)
        if not run and task.status in {"ready", "blocked"}:
            # An interrupted implementation may have already written its outputs.
            # Preserve the original test scope when upgrading alongside done tasks.
            sibling = self.session.scalar(select(Task).where(
                Task.project_id == task.project_id, Task.change_id == task.change_id,
                Task.task_plan_id == task.task_plan_id, Task.status == "done",
            ).limit(1))
            if sibling and self.revalidation_allowed(sibling):
                candidate = self._final_recheck_run(sibling)
                if (candidate and candidate.status == "blocked" and not candidate.owner
                        and not candidate.lease_until and not candidate.active_task_id
                        and self.session.scalar(select(Task.task_id).where(
                            Task.task_plan_id == task.task_plan_id, Task.status == "blocked",
                        ).limit(1))):
                    run = candidate
        if not run:
            return None
        source = self.session.scalar(select(TestPreparation).where(
            TestPreparation.task_id == task.task_id,
            TestPreparation.status == "prepared",
            TestPreparation.configuration_digest == run.configuration_digest,
        ).order_by(TestPreparation.generation.desc()).limit(1))
        if not source:
            raise ValueError("Missing sealed baseline for final validation")
        self._validate(source, digest, workspace, run.configuration_digest)
        return self.session.get(TestPreparationEvidence, source.preparation_id).content

    def revalidation_allowed(self, task):
        from mcp_sdd.db.models import TaskPlan
        from mcp_sdd.planning import specification_digest

        if task.status != "done":
            return False
        plan = self.session.get(TaskPlan, task.task_plan_id)
        spec = self.session.get(Specification, task.specification_id)
        return (plan.status in {"active", "approved"} and spec.status == "approved"
                and plan.metadata_json.get("source_specification_digest")
                == specification_digest(spec)
                and (str(task.task_id) in plan.metadata_json.get("revalidate_tasks", [])
                     or self._final_recheck_run(task) is not None))

    def _pending_repair(self, task):
        from mcp_sdd.db.models import ExecutionRun

        if task.status not in {"test_failed", "done"}:
            return None
        run = self.session.scalar(select(ExecutionRun).where(
            ExecutionRun.project_id == task.project_id, ExecutionRun.change_id == task.change_id
        ))
        if task.status == "done" and (not run or run.status != "blocked"
                                      or not self._final_recheck_run(task)):
            return None
        for event in reversed(run.events if run else []):
            if event.get("task_id") != str(task.task_id):
                continue
            if event["action"] == "recovery_test_sealed":
                return None
            if (event["action"] == "recovery_test_approved"
                    and event["task_version"] == task.current_version):
                return run, event
        return None

    def _repair_info(self, task, repair, digest, workspace):
        run, event = repair
        source = self.session.get(TestPreparation, UUID(event["preparation_id"]))
        if (not source or source.task_id != task.task_id
                or source.generation != event["generation"] or run.workspace != workspace):
            raise ValueError("Invalid repair source")
        # A release may change while a repair is pending. Validate the immutable
        # baseline against the approving run, never as a certificate for the new host.
        self._validate(source, digest, workspace, run.configuration_digest)
        evidence = self.session.get(TestPreparationEvidence, source.preparation_id)
        if evidence.content.get("configuration_digest") != run.configuration_digest:
            raise ValueError("Invalid repair source configuration")
        return {"repairs": event["repairs"],
                "artifacts": evidence.content["artifacts"],
                "results": evidence.content["initial_results"]}

    def acquire(self, project_id, change_id, task_id, owner, workspace, configuration_digest):
        owner = _text(owner, "owner")
        if len(owner) > 128:
            raise ValueError("Owner too long")
        task = self._scope(project_id, change_id, task_id)
        if task.status in {"in_progress", "pending_validation", "rejected", "skipped"} or (
            task.status == "done" and not self.revalidation_allowed(task)
        ):
            raise ValueError("Task cannot be prepared in its current state")
        workspace = self._workspace(project_id, workspace)
        configuration_digest = _sha(configuration_digest)
        _, revisions, digest = self._catalog(project_id, change_id, task)
        row = self._latest(task_id)
        pending = self._pending_repair(task)
        repair = (
            {"repair": self._repair_info(task, pending, digest, workspace)} if pending else {}
        )
        if not pending and (not row or row.status != "prepared"
                            or row.configuration_digest != configuration_digest):
            baseline = self._final_baseline(task, digest, workspace)
            if baseline:
                repair = {"repair": {"repairs": {}, "artifacts": baseline["artifacts"]},
                          "reuse_author_session_id": baseline["author_session_id"]}
        if row and row.status == "generating":
            if row.lease_until <= self._now():
                raise ValueError("EXPIRED_TEST_PREPARATION_REQUIRES_RECONCILIATION")
            if (
                row.owner != owner
                or row.workspace != workspace
                or row.configuration_digest != configuration_digest
                or row.catalog_digest != digest
            ):
                raise ValueError("TEST_PREPARATION_ALREADY_RESERVED")
            return {**self.view(row), **repair}
        if row and row.status == "prepared" and not pending:
            try:
                self._validate(row, digest, workspace, configuration_digest)
                return {**self.view(row), **repair}
            except (ValueError, OSError):
                if self._final_recheck_run(task) and not repair:
                    raise
                # New generation; the old certificate stays immutable.
        row = TestPreparation(
            task_id=task_id,
            generation=(row.generation + 1 if row else 1),
            status="generating",
            owner=owner,
            lease_until=self._now() + timedelta(seconds=LEASE_SECONDS),
            workspace=workspace,
            configuration_digest=configuration_digest,
            catalog_digest=digest,
            revisions=revisions,
        )
        self.session.add(row)
        self.session.flush()
        return {**self.view(row), **repair}

    def _owned(self, project_id, change_id, task_id, owner, generation):
        task = self._scope(project_id, change_id, task_id)
        row = self._latest(task_id)
        if (
            row is None
            or type(generation) is not int
            or row.generation != generation
            or row.owner != owner
            or row.status != "generating"
            or row.lease_until <= self._now()
        ):
            raise ValueError("TEST_PREPARATION_LEASE_LOST")
        if task.status in {"in_progress", "pending_validation", "rejected", "skipped"} or (
            task.status == "done" and not self.revalidation_allowed(task)
        ):
            raise ValueError("Task changed during test preparation")
        _, _, digest = self._catalog(project_id, change_id, task)
        if row.catalog_digest != digest:
            raise ValueError("TEST_PREPARATION_OBSOLETE")
        self._workspace(project_id, row.workspace)
        return row

    def renew(self, project_id, change_id, task_id, owner, generation):
        row = self._owned(project_id, change_id, task_id, owner, generation)
        row.lease_until = self._now() + timedelta(seconds=LEASE_SECONDS)
        self.session.flush()
        return self.view(row)

    def block(self, project_id, change_id, task_id, owner, generation, reason):
        row = self._owned(project_id, change_id, task_id, owner, generation)
        row.status, row.reason = "blocked", _text(reason, "reason")
        self.session.flush()
        return self.view(row)

    def reconcile(self, project_id, change_id, task_id, generation):
        self._scope(project_id, change_id, task_id)
        row = self._latest(task_id)
        if row is None or type(generation) is not int or row.generation != generation:
            raise ValueError("TEST_PREPARATION_GENERATION_CONFLICT")
        if row.status != "generating":
            return self.view(row)
        if row.lease_until > self._now():
            raise ValueError("Cannot reconcile a live test preparation")
        row.status, row.reason = "blocked", "EXPIRED_TEST_PREPARATION"
        self.session.flush()
        return self.view(row)

    def seal(
        self,
        project_id,
        change_id,
        task_id,
        owner,
        generation,
        artifacts,
        initial_results,
        author_session_id,
    ):
        if not isinstance(author_session_id, str):
            raise ValueError("Host-observed author session UUID required")
        author_session_id = str(UUID(author_session_id))
        task = self._scope(project_id, change_id, task_id)
        existing = self._latest(task_id)
        if (
            existing
            and existing.status == "prepared"
            and existing.owner == owner
            and type(generation) is int
            and existing.generation == generation
        ):
            evidence = self.session.get(TestPreparationEvidence, existing.preparation_id)
            if (
                evidence is None
                or evidence.content.get("artifacts") != artifacts
                or evidence.content.get("initial_results") != initial_results
                or evidence.content.get("author_session_id") != author_session_id
            ):
                raise ValueError("TEST_PREPARATION_SEAL_CONFLICT")
            _, _, digest = self._catalog(project_id, change_id, task)
            return self._validate(
                existing, digest, existing.workspace, existing.configuration_digest
            )
        row = self._owned(project_id, change_id, task_id, owner, generation)
        tests, _, _ = self._catalog(
            project_id,
            change_id,
            TestCatalogService(self.session)._task(project_id, change_id, task_id),
        )
        if any(test["definition"]["mode"] != "script" for test in tests):
            raise ValueError("AGENT_REVIEW_RUNNER_NOT_AVAILABLE")
        if not isinstance(artifacts, list) or not artifacts or len(artifacts) > 100:
            raise ValueError("Test artifacts required")
        expected = {test["test_revision_id"] for test in tests}
        mapped, paths = set(), set()
        prefix = self.view(row)["artifact_directory"]
        normalized = []
        for artifact in artifacts:
            if not isinstance(artifact, dict) or set(artifact) != {
                "test_revision_id",
                "path",
                "sha256",
            }:
                raise ValueError("Invalid test artifact fields")
            revision = artifact["test_revision_id"]
            if revision not in expected or revision in mapped or artifact["path"] in paths:
                raise ValueError("Test artifact revision missing, duplicate or out of scope")
            test = next(test for test in tests if test["test_revision_id"] == revision)
            runner = test["definition"].get("runner", "python_unittest")
            if runner not in {"python_unittest", "playwright_html"}:
                raise ValueError("Unsupported test runner")
            extension = "json" if runner == "playwright_html" else "py"
            if artifact["path"] != f"{prefix}/test_{revision.replace('-', '')}.{extension}":
                raise ValueError("Test artifact filename outside runner and revision contract")
            data = _artifact_bytes(row.workspace, artifact["path"], prefix)
            actual = hashlib.sha256(data).hexdigest()
            if runner == "playwright_html":
                related = [task] + [
                    TestCatalogService(self.session)._task(project_id, change_id, related_id)
                    for related_id in test["definition"].get("additional_task_ids", [])
                ]
                outputs = [output["path"] for entry in related for output in entry.expected_outputs]
                validate_html_manifest(data, outputs)
            if actual != _sha(artifact["sha256"]):
                raise ValueError("Test artifact digest mismatch")
            mapped.add(revision)
            paths.add(artifact["path"])
            normalized.append(dict(artifact))
        if mapped != expected:
            raise ValueError("Every current test revision needs its own artifact")
        self._validate_initial(tests, initial_results)
        pending = self._pending_repair(task)
        if not pending:
            baseline = self._final_baseline(task, row.catalog_digest, row.workspace)
            if baseline and task.status == "done" and any(
                result["outcome"] != "passed" for result in initial_results
                if any(test["test_revision_id"] == result["test_revision_id"]
                       and test["definition"].get("execution_stage", "task") == "task"
                       for test in tests)
            ):
                raise ValueError("Completed task must pass revalidation on the new host")
            if baseline and (
                baseline["author_session_id"] != author_session_id
                or {r["receipt_id"] for r in baseline["initial_results"]}
                & {r["receipt_id"] for r in initial_results}
                or {a["test_revision_id"]: a["sha256"] for a in baseline["artifacts"]}
                != {a["test_revision_id"]: a["sha256"] for a in normalized}
            ):
                raise ValueError("Final revalidation must preserve the sealed test artifacts")
        if pending:
            run, event = pending
            info = self._repair_info(task, pending, row.catalog_digest, row.workspace)
            old = {a["test_revision_id"]: a["sha256"] for a in info["artifacts"]}
            changed = {a["test_revision_id"] for a in normalized
                       if a["sha256"] != old[a["test_revision_id"]]}
            if changed != set(info["repairs"]):
                raise ValueError("Only the approved test artifacts may change")
            counts = {r["test_revision_id"]: r["tests_run"] for r in info["results"]}
            if any(r["tests_run"] < counts[r["test_revision_id"]] for r in initial_results):
                raise ValueError("Test repair must not reduce coverage")
            from mcp_sdd.execution import ExecutionService

            ExecutionService(self.session)._event(
                run, "recovery_test_sealed", task_id=str(task_id), generation=generation,
                correlation_id=event["correlation_id"], test_revision_ids=sorted(info["repairs"]),
                preparation_id=str(row.preparation_id), author_session_id=author_session_id
            )
        runners = {
            test["test_revision_id"]: test["definition"].get("runner", "python_unittest")
            for test in tests
        }
        evidence = {
            "runner": "host-script-runners-v1"
            if "playwright_html" in runners.values()
            else "python-unittest-v1",
            "runners": runners,
            "author_session_id": author_session_id,
            "artifacts": normalized,
            "initial_results": initial_results,
            "catalog_digest": row.catalog_digest,
            "configuration_digest": row.configuration_digest,
            "preparation_id": str(row.preparation_id),
            "generation": row.generation,
        }
        self.session.add(
            TestPreparationEvidence(
                preparation_id=row.preparation_id, content=evidence, digest=_digest(evidence)
            )
        )
        if row.lease_until <= self._now():
            raise ValueError("TEST_PREPARATION_LEASE_LOST")
        row.status = "prepared"
        self.session.flush()
        return self.view(row)

    def _validate_initial(self, tests, results):
        own = {test["test_revision_id"] for test in tests}
        if not isinstance(results, list) or len(results) != len(own):
            raise ValueError("Initial execution required for every prepared test")
        seen = set()
        for receipt in results:
            if not isinstance(receipt, dict) or set(receipt) != {
                "test_revision_id",
                "origin",
                "outcome",
                "classification",
                "tests_run",
                "receipt_id",
                "workspace_snapshot_sha256",
                "stdout_sha256",
                "stderr_sha256",
            }:
                raise ValueError("Invalid initial host runner receipt")
            revision = receipt["test_revision_id"]
            if revision not in own or revision in seen or receipt["origin"] != "host_script":
                raise ValueError("Initial result scope/origin mismatch")
            seen.add(revision)
            if (
                type(receipt["tests_run"]) is not int
                or receipt["tests_run"] < 1
                or receipt["tests_run"] > 100_000
            ):
                raise ValueError("Zero tests cannot establish readiness")
            if (receipt["outcome"], receipt["classification"]) not in {
                ("passed", "existing_behavior"),
                ("failed", "functional"),
            }:
                raise ValueError("Infrastructure or inconclusive results cannot prepare tests")
            UUID(receipt["receipt_id"])
            for field in ("workspace_snapshot_sha256", "stdout_sha256", "stderr_sha256"):
                _sha(receipt[field])

    def _validate(self, row, catalog_digest, workspace, configuration_digest):
        if (
            row.status != "prepared"
            or row.catalog_digest != catalog_digest
            or row.workspace != workspace
            or row.configuration_digest != configuration_digest
        ):
            raise ValueError("TEST_ARTIFACTS_NOT_PREPARED")
        evidence = self.session.get(TestPreparationEvidence, row.preparation_id)
        if (
            evidence is None
            or evidence.digest != _digest(evidence.content)
            or evidence.content.get("catalog_digest") != row.catalog_digest
        ):
            raise ValueError("TEST_PREPARATION_EVIDENCE_INVALID")
        prefix = self.view(row)["artifact_directory"]
        for artifact in evidence.content["artifacts"]:
            if artifact_digest(workspace, artifact["path"], prefix) != artifact["sha256"]:
                raise ValueError("TEST_ARTIFACTS_CHANGED")
        return self.view(row)

    def require_prepared(self, project_id, change_id, task_id, workspace, configuration_digest):
        task = self._scope(project_id, change_id, task_id)
        spec = self.session.get(Specification, task.specification_id)
        if spec is None:
            raise ValueError("Task specification not found")
        validate_execution_contract(spec.metadata_json)
        if tasks_independent(spec.metadata_json):
            incompatible = self.session.scalar(
                select(TaskDependency.task_dependency_id)
                .where(
                    TaskDependency.project_id == project_id,
                    exists().where(
                        Task.task_id == TaskDependency.task_id,
                        Task.project_id == project_id,
                        Task.change_id == change_id,
                        Task.specification_id == spec.specification_id,
                    ),
                    exists().where(
                        Task.task_id == TaskDependency.depends_on_task_id,
                        Task.project_id == project_id,
                        Task.change_id == change_id,
                        Task.specification_id == spec.specification_id,
                    ),
                )
                .limit(1)
            )
            if incompatible is not None:
                raise ValueError(
                    "TASKS_INDEPENDENT: implementation task dependencies are forbidden"
                )
        _, _, digest = self._catalog(project_id, change_id, task)
        workspace = self._workspace(project_id, workspace)
        row = self._latest(task_id)
        if row is None:
            raise ValueError("TEST_ARTIFACTS_NOT_PREPARED")
        try:
            return self._validate(row, digest, workspace, _sha(configuration_digest))
        except OSError as exc:
            raise ValueError("TEST_ARTIFACTS_MISSING") from exc

    def status(self, project_id, change_id, task_id, workspace, configuration_digest):
        task = self._scope(project_id, change_id, task_id)
        row = self._latest(task_id)
        if row is None:
            return {"task_id": str(task_id), "status": "pending"}
        try:
            _, _, digest = self._catalog(project_id, change_id, task)
            if (
                row.catalog_digest != digest
                or row.workspace != workspace
                or row.configuration_digest != configuration_digest
            ):
                return self.view(row, status="obsolete")
            if row.status == "prepared":
                self._validate(row, digest, workspace, configuration_digest)
        except (ValueError, OSError):
            return self.view(row, status="obsolete")
        return self.view(row)
