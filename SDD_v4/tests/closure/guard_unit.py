"""Fault injection on copies of receipts, never modify the immutable table."""

from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

import pytest
from mcp_sdd.final_validation import final_validation_digest
from v4_guard import ClosureError, verify_receipts


@pytest.mark.parametrize(
    "fault",
    [
        "none",
        "missing",
        "digest",
        "commit",
        "check",
        "snapshot",
        "fence",
        "task",
        "preparation",
        "duplicate",
    ],
)
def test_receipt_pair(fault):
    task, revision = uuid4(), uuid4()
    ids = uuid4(), uuid4()
    rows = []
    for phase in ("task", "final"):
        rid = uuid4()
        content = {
            "phase": phase,
            "checkId": "test_" + revision.hex,
            "runId": str(rid),
            "taskId": str(task),
            "workspace": "/demo",
            "testsRun": 1,
            "gitCommit": "abc",
            "snapshotPaths": ["a.py"],
            "configurationDigest": "config",
            "workspaceSnapshotSha256": "snapshot",
            "exitCode": 0,
            "outcome": "passed",
        }
        rows.append(
            SimpleNamespace(
                receipt_id=rid,
                task_id=task,
                fence=len(rows) + 1,
                content=content,
                digest=final_validation_digest(content),
            )
        )
    run = {
        "run_id": str(uuid4()),
        "workspace": "/demo",
        "configuration_digest": "config",
        "snapshot_paths": ["a.py"],
        "fence": 2,
        "events": [
            {
                "action": "done",
                "task_id": str(task),
                "fence": 1,
                "receipt_ids": [str(rows[0].receipt_id)],
            },
            {
                "action": "final_tests_verified",
                "workspace_digest": "snapshot",
                "preparation_ids": ["prep"],
                "receipt_ids": [str(rows[1].receipt_id)],
            },
        ],
    }
    changes = {
        "commit": "gitCommit",
        "check": "checkId",
        "snapshot": "workspaceSnapshotSha256",
        "task": "taskId",
    }
    if fault in changes:
        rows[0].content[changes[fault]] = "stale"
        rows[0].digest = final_validation_digest(rows[0].content)
    elif fault == "missing":
        rows.pop()
    elif fault == "digest":
        rows[1].digest = "stale"
    elif fault == "fence":
        rows[1].fence = 1
    elif fault == "preparation":
        run["events"][-1]["preparation_ids"] = []
    elif fault == "duplicate":
        run["events"][-1]["receipt_ids"] *= 2
    session = SimpleNamespace(scalars=lambda _: rows)
    with (
        patch("v4_guard.TestCatalogService") as catalog,
        patch("v4_guard.TestPreparationService") as prep,
    ):
        catalog.return_value.verify_change.return_value = {
            "tasks": [
                {"task_id": str(task), "tests": [{"test_revision_id": str(revision)}]}
            ]
        }
        prep.return_value.require_prepared.return_value = {"preparation_id": "prep"}
        if fault == "none":
            verify_receipts(session, ids, run, "abc")
        else:
            with pytest.raises(ClosureError):
                verify_receipts(session, ids, run, "abc")


@pytest.mark.parametrize(
    "required,passed",
    [("test_real", True), ("test_skipped", False), ("test_missing", False)],
)
def test_named_amendment_needs_observed_success(tmp_path, required, passed):
    import subprocess
    import sys

    from v4_execution import SUITE

    (tmp_path / "app.py").write_text("value=1")
    tests = tmp_path / "tests"
    tests.mkdir()
    (tests / "test_smoke.py").write_text("""
import sys,unittest
class Results(unittest.TestCase):
    def test_real(self):
        print('HTTP log',file=sys.stderr)
    @unittest.skip('not implemented')
    def test_skipped(self):
        pass
""")
    code = f"OUTPUTS=['app.py']\nREQUIRED={[required]!r}\n" + SUITE
    result = subprocess.run(
        [sys.executable, "-I", "-B", "-"],
        input=code,
        cwd=tmp_path,
        text=True,
        capture_output=True,
        check=False,
    )
    assert "Ran 1 test" in result.stderr
    assert result.returncode == (0 if passed else 1)


def test_review_changes_when_deliverable_changes(tmp_path):
    from v4_guard import review_digest

    output = tmp_path / "app.py"
    output.write_text("x=1")
    task = SimpleNamespace(
        task_id=uuid4(),
        change_id=uuid4(),
        specification_id=uuid4(),
        expected_outputs=[{"path": "app.py"}],
    )
    session = SimpleNamespace(get=lambda *_: SimpleNamespace(status="approved"))
    event = SimpleNamespace(human_validation_event_id=uuid4())
    with (
        patch("v4_guard.specification_digest", return_value="spec"),
        patch("v4_guard.task_contract_digest", return_value="task"),
    ):
        prior = review_digest(session, task, tmp_path, event)
        output.write_text("x=2")
        assert prior != review_digest(session, task, tmp_path, event)
        output.write_text("x=1")
        event.human_validation_event_id = uuid4()
        assert prior != review_digest(session, task, tmp_path, event)
