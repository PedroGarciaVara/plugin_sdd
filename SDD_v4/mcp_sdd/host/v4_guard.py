"""Private host checks shared by review, task execution and final acceptance."""

from uuid import UUID

from mcp_sdd.db.models import (
    Change,
    ExecutionReceipt,
    Finding,
    OpenQuestion,
    Project,
    Specification,
    Task,
)
from mcp_sdd.db.repositories.core import SqlAlchemyCoreRepository
from mcp_sdd.execution_access import verify_execution_access
from mcp_sdd.final_validation import final_validation_digest
from mcp_sdd.planning import specification_digest
from mcp_sdd.verification_catalog import TestCatalogService, task_contract_digest
from mcp_sdd.verification_preparation import TestPreparationService
from mcp_sdd.workspace_snapshot import workspace_digest
from sqlalchemy import or_, select


class ClosureError(Exception):
    """Only these host-owned diagnostics may reach the UI."""


def review_digest(session, task, root, event):
    spec = session.get(Specification, task.specification_id)
    if not spec or spec.status != "approved":
        raise ClosureError("La especificación no está aprobada.")
    paths = sorted({item["path"] for item in task.expected_outputs})
    return final_validation_digest(
        {
            "task": str(task.task_id),
            "change": str(task.change_id),
            "approval": str(event.human_validation_event_id),
            "spec": specification_digest(spec),
            "contract": task_contract_digest(task),
            "outputs": workspace_digest(str(root), paths),
        }
    )


def guard(session, request):
    verify_execution_access(session)
    project = session.scalars(
        select(Project).where(Project.name == request["project_name"])
    ).one()
    p, c = project.project_id, UUID(request["change_id"])
    event = SqlAlchemyCoreRepository(session)._require_current_requirement_approval(
        p, c
    )
    if session.scalar(
        select(OpenQuestion.open_question_id)
        .filter_by(project_id=p, change_id=c, status="open")
        .limit(1)
    ):
        raise ClosureError("Hay preguntas o ampliaciones de alcance pendientes.")
    if session.scalar(
        select(Finding.finding_id)
        .filter_by(project_id=p, change_id=c, status="open")
        .where(
            or_(
                Finding.severity.in_(["critical", "high"]),
                Finding.finding_type == "amendment",
            )
        )
        .limit(1)
    ):
        raise ClosureError("Hay hallazgos bloqueantes sin resolver.")
    reviews = request.get("reviews")
    if reviews is not None:
        tasks = list(session.scalars(select(Task).filter_by(project_id=p, change_id=c)))
        if not tasks or set(reviews) != {str(t.task_id) for t in tasks}:
            raise ClosureError("Falta la revisión independiente de alguna tarea.")
        root = project.local_path
        if request.get("action") == "check_closure":
            from worktree import validate_worktree

            req = request["requirement_id"]
            if session.get(Change, c).change_key != "CH-" + req:
                raise ClosureError("El cambio no corresponde al requerimiento.")
            root = validate_worktree(root, req, request["branch"], request["worktree"])
        for task in tasks:
            if reviews[str(task.task_id)] != review_digest(session, task, root, event):
                raise ClosureError(
                    "La revisión de tarea ya no corresponde al alcance o al código."
                )
        TestCatalogService(session).verify_change(p, c)
    return p, c


def verify_receipts(session, ids, run, commit):
    p, c = ids
    final = run["events"][-1]
    expected = set()
    preparations = set()
    for entry in TestCatalogService(session).verify_change(p, c)["tasks"]:
        tid = entry["task_id"]
        row = TestPreparationService(session).require_prepared(
            p, c, UUID(tid), run["workspace"], run["configuration_digest"]
        )
        preparations.add(row["preparation_id"])
        for test in entry["tests"]:
            expected.add((tid, "test_" + UUID(test["test_revision_id"]).hex))
    if not expected or preparations != set(final["preparation_ids"]):
        raise ClosureError("La preparación de pruebas ya no está vigente.")
    done = {
        event["task_id"]: event for event in run["events"] if event["action"] == "done"
    }
    receipts = {
        str(r.receipt_id): r
        for r in session.scalars(
            select(ExecutionReceipt).filter_by(
                project_id=p, change_id=c, run_id=UUID(run["run_id"])
            )
        )
    }
    for phase, events in (("task", done.values()), ("final", [final])):
        seen = set()
        for event in events:
            for rid in event["receipt_ids"]:
                r = receipts.get(rid)
                if r is None:
                    raise ClosureError("Falta un recibo de ejecución.")
                content = r.content
                key = (str(r.task_id), content.get("checkId"))
                if (
                    r.digest != final_validation_digest(content)
                    or key in seen
                    or key not in expected
                    or r.fence != event.get("fence", run["fence"])
                    or event.get("task_id", key[0]) != key[0]
                    or content.get("taskId") != key[0]
                    or content.get("runId") != rid
                    or content.get("phase", "task") != phase
                    or content.get("outcome") != "passed"
                    or content.get("exitCode") != 0
                    or content.get("testsRun") != 1
                    or content.get("gitCommit") != commit
                    or content.get("workspace") != run["workspace"]
                    or content.get("configurationDigest") != run["configuration_digest"]
                    or content.get("snapshotPaths") != run["snapshot_paths"]
                    or content.get("workspaceSnapshotSha256")
                    != final["workspace_digest"]
                ):
                    raise ClosureError(
                        "Recibo incompatible con la revisión o el commit vigente."
                    )
                seen.add(key)
        if seen != expected:
            raise ClosureError("Faltan recibos para las revisiones vigentes.")
