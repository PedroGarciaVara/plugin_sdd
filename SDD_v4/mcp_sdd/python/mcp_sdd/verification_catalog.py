"""Atomic test catalog proposals with immutable history and optimistic revisions.

Caller owns the transaction. This service does not run commands, assert readiness,
or change task status. Script commands remain untrusted proposals for the host.
"""

import hashlib
import json
from uuid import UUID

from sqlalchemy import select

from mcp_sdd.db.models import Specification, Task
from mcp_sdd.db.models.verification_catalog import TestDefinition, TestRevision
from mcp_sdd.planning import expected_final_test_count, specification_digest


def _text(value, label):
    if not isinstance(value, str) or not value.strip() or len(value) > 16000:
        raise ValueError(f"{label} must be nonempty text (max 16000 characters)")
    return value.strip()


def validate_case(value):
    """Normalize the author contract; reject ambiguous outcomes and opaque reviews."""
    fields = {
        "description",
        "mode",
        "expected_result",
        "acceptance_checks",
        "required",
        "procedure",
        "automation_exception",
        "additional_task_ids",
        "execution_stage",
        "runner",
    }
    if not isinstance(value, dict) or set(value) - fields:
        raise ValueError("Unknown test definition fields")
    mode = value.get("mode")
    if mode not in {"script", "agent_review"}:
        raise ValueError("mode must be script or agent_review")
    runner = value.get("runner")
    if mode == "script":
        if runner is None:
            runner = "python_unittest"
        if not isinstance(runner, str) or runner not in {"python_unittest", "playwright_html"}:
            raise ValueError("script runner must be python_unittest or playwright_html")
    elif runner is not None:
        raise ValueError("agent_review does not support an executable runner")
    checks = value.get("acceptance_checks")
    if not isinstance(checks, list) or not checks or len(checks) > 100:
        raise ValueError("acceptance_checks must identify task acceptance checks")
    checks = sorted({_text(item, "acceptance check") for item in checks})
    procedure = value.get("procedure")
    if not isinstance(procedure, list) or not procedure or len(procedure) > 100:
        raise ValueError("procedure must describe executable steps or specific review steps")
    required = value.get("required", True)
    if type(required) is not bool:
        raise ValueError("required must be boolean")
    extra = value.get("additional_task_ids", [])
    if not isinstance(extra, list) or len(extra) > 100:
        raise ValueError("additional_task_ids must be a bounded list")
    stage = value.get("execution_stage", "task")
    if stage not in {"task", "final"}:
        raise ValueError("execution_stage must be task or final")
    if stage == "task" and extra:
        raise ValueError("Cross-task tests must use execution_stage final")
    if stage == "final" and not extra:
        raise ValueError("Final integration tests must identify additional_task_ids")
    reason = value.get("automation_exception")
    if mode == "agent_review":
        reason = _text(reason, "automation_exception")
    elif reason is not None:
        raise ValueError("script cases do not have an automation exception")
    result = {
        "description": _text(value.get("description"), "description"),
        "mode": mode,
        "execution_stage": stage,
        "expected_result": _text(value.get("expected_result"), "expected_result"),
        "acceptance_checks": checks,
        "required": required,
        "procedure": [_text(step, "procedure step") for step in procedure],
        "automation_exception": reason,
        "additional_task_ids": sorted({str(UUID(str(item))) for item in extra}),
    }
    if mode == "script":
        result["runner"] = runner
    return result


def _digest(content):
    return hashlib.sha256(
        json.dumps(content, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()


def task_contract_digest(task):
    return _digest(
        {
            key: getattr(task, key)
            for key in (
                "title",
                "objective",
                "input_artifacts",
                "expected_outputs",
                "in_scope",
                "out_of_scope",
                "acceptance_checks",
                "traceability",
                "required_skills",
                "implementation_notes",
                "failure_handling",
                "code_examples",
            )
        }
    )


def task_tests_only(spec):
    from mcp_sdd.execution_contract import validate_execution_contract

    contract = validate_execution_contract(spec.metadata_json)
    return contract.get("task_tests_only") is True


class TestCatalogService:
    __test__ = False

    def __init__(self, session):
        self.session = session

    def _task(self, project_id, change_id, task_id, *, lock=False):
        query = select(Task).where(
            Task.task_id == task_id, Task.project_id == project_id, Task.change_id == change_id
        )
        if lock:
            query = query.with_for_update()
        task = self.session.scalar(query)
        if task is None:
            raise ValueError("Task not found in project/change scope")
        return task

    def propose(
        self,
        project_id,
        change_id,
        task_id,
        *,
        test_key,
        expected_revision,
        request_key,
        definition,
    ):
        test_key = _text(test_key, "test_key")
        request_key = _text(request_key, "request_key")
        if type(expected_revision) is not int or expected_revision < 0:
            raise ValueError("expected_revision must be a nonnegative integer")
        # Serializes first creation as well as updates; cannot race duplicate stable IDs.
        task = self._task(project_id, change_id, task_id, lock=True)
        content = validate_case(definition)
        if set(content["acceptance_checks"]) - set(task.acceptance_checks):
            raise ValueError("Test references unknown task acceptance checks")
        for related in content["additional_task_ids"]:
            if related == str(task.task_id):
                raise ValueError("Primary task cannot also be an additional task")
            self._task(project_id, change_id, UUID(related))
        spec = self.session.get(Specification, task.specification_id)
        if spec is None or spec.status != "approved":
            raise ValueError("Test preparation requires an approved specification")
        if task_tests_only(spec) and content["execution_stage"] != "task":
            raise ValueError(
                "TASK_TESTS_ONLY: approved specification forbids final/cross-task tests. "
                "The host verifies test preparation and independence; do not map unrelated checks."
            )
        content.update(
            {
                "specification_id": str(spec.specification_id),
                "specification_digest": specification_digest(spec),
                "specification_version": spec.current_version,
                "task_contract_digest": task_contract_digest(task),
            }
        )
        digest = _digest(content)
        stable = self.session.scalar(
            select(TestDefinition).where(
                TestDefinition.task_id == task.task_id, TestDefinition.test_key == test_key
            )
        )
        if stable:
            replay = self.session.scalar(
                select(TestRevision).where(
                    TestRevision.test_id == stable.test_id, TestRevision.request_key == request_key
                )
            )
            if replay:
                # Old proposals predate execution_stage; its default must not break replay.
                compatible = {
                    **replay.content,
                    "execution_stage": replay.content.get("execution_stage", "task"),
                }
                if replay.content.get("mode") == "script":
                    compatible["runner"] = replay.content.get("runner", "python_unittest")
                if replay.digest != digest and _digest(compatible) != digest:
                    raise ValueError("Idempotency conflict: request content changed")
                return self._view(replay)
        if task.status in {"in_progress", "pending_validation"}:
            raise ValueError("Cannot change tests during implementation or validation")
        current = (
            self.session.scalar(
                select(TestRevision)
                .where(TestRevision.test_id == stable.test_id)
                .order_by(TestRevision.revision.desc())
                .limit(1)
            )
            if stable
            else None
        )
        if expected_revision != (current.revision if current else 0):
            raise ValueError("Test revision conflict")
        if not stable:
            stable = TestDefinition(task_id=task.task_id, test_key=test_key)
            self.session.add(stable)
            self.session.flush()
        revision = TestRevision(
            test_id=stable.test_id,
            revision=expected_revision + 1,
            request_key=request_key,
            content=content,
            digest=digest,
        )
        self.session.add(revision)
        self.session.flush()
        return self._view(revision)

    def list(self, project_id, change_id, task_id):
        self._task(project_id, change_id, task_id)
        revisions = self.session.scalars(
            select(TestRevision)
            .join(TestDefinition)
            .where(TestDefinition.task_id == task_id)
            .order_by(TestDefinition.test_key, TestRevision.revision)
        )
        return [self._view(item) for item in revisions]

    def _view(self, item):
        stable = self.session.get(TestDefinition, item.test_id)
        return {
            "task_id": str(stable.task_id),
            "test_key": stable.test_key,
            "test_id": str(item.test_id),
            "test_revision_id": str(item.test_revision_id),
            "revision": item.revision,
            "digest": item.digest,
            "definition": item.content,
            "readiness": "not_assessed",
        }

    def verify_change(self, project_id, change_id, specification_id=None):
        """Host verifies persisted coverage; catalog validity is not execution readiness."""
        query = select(Task).where(Task.project_id == project_id, Task.change_id == change_id)
        if specification_id is not None:
            query = query.where(Task.specification_id == specification_id)
        tasks = list(self.session.scalars(query.order_by(Task.task_key)))
        tasks = [task for task in tasks if task.status not in {"rejected", "skipped"}]
        if not tasks:
            raise ValueError("No tasks exist to prepare tests")
        result = []
        for task in tasks:
            spec = self.session.get(Specification, task.specification_id)
            if spec is None or spec.status != "approved":
                raise ValueError("Test catalog specification is not approved")
            revisions = self.list(project_id, change_id, task.task_id)
            latest = {}
            for revision in revisions:
                latest[revision["test_id"]] = revision
            if not latest:
                raise ValueError(f"TEST_CATALOG_MISSING: {task.task_key}")
            if not any(
                row["definition"]["required"]
                and row["definition"].get("execution_stage", "task") == "task"
                for row in latest.values()
            ):
                raise ValueError(f"TASK_TESTS_MISSING: {task.task_key}")
            covered = set()
            for revision in latest.values():
                content = revision["definition"]
                if task_tests_only(spec) and content.get("execution_stage", "task") != "task":
                    raise ValueError("TEST_CATALOG_POLICY_CONFLICT: TASK_TESTS_ONLY")
                if content["specification_digest"] != specification_digest(spec):
                    raise ValueError(f"TEST_CATALOG_OBSOLETE: {task.task_key}")
                if content["task_contract_digest"] != task_contract_digest(task):
                    raise ValueError(f"TEST_CATALOG_OBSOLETE: {task.task_key}")
                if revision["digest"] != _digest(content):
                    raise ValueError("Test revision digest mismatch")
                if content["required"]:
                    covered.update(content["acceptance_checks"])
            if set(task.acceptance_checks) - covered:
                raise ValueError(f"TEST_COVERAGE_INCOMPLETE: {task.task_key}")
            result.append({"task_id": str(task.task_id), "tests": list(latest.values())})
        for spec_id in {task.specification_id for task in tasks}:
            spec = self.session.get(Specification, spec_id)
            count = expected_final_test_count(spec)
            if count is None:
                continue
            task_ids = {str(task.task_id) for task in tasks if task.specification_id == spec_id}
            finals = [
                test
                for row in result
                if row["task_id"] in task_ids
                for test in row["tests"]
                if test["definition"].get("execution_stage", "task") == "final"
            ]
            if len(finals) != count or any(not test["definition"]["required"] for test in finals):
                raise ValueError("FINAL_TEST_COUNT_MISMATCH: specification integration coverage")
        return {
            "tasks": result,
            "test_count": sum(len(row["tests"]) for row in result),
            "catalog_status": "verified",
            "execution_readiness": "not_prepared",
        }
