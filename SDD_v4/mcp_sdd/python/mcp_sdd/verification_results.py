"""Read-only projection of host evidence, scoped to the latest prepared generation."""

from sqlalchemy import func, select

from mcp_sdd.db.models import ExecutionReceipt, ExecutionRun, Task
from mcp_sdd.db.models.verification_preparation import TestPreparation, TestPreparationEvidence
from mcp_sdd.final_validation import final_validation_digest
from mcp_sdd.verification_catalog import _digest


def current_test_results(session, project_id, change_id, specification_id):
    latest_generation = (
        select(func.max(TestPreparation.generation))
        .where(TestPreparation.task_id == Task.task_id)
        .correlate(Task)
        .scalar_subquery()
    )
    latest = session.scalars(
        select(TestPreparation)
        .join(Task)
        .where(
            Task.project_id == project_id,
            Task.change_id == change_id,
            Task.specification_id == specification_id,
        )
        .where(TestPreparation.generation == latest_generation)
    ).all()
    results, generation, checks = {}, {}, {}
    for row in latest:
        if row.status != "prepared":
            continue
        evidence = session.get(TestPreparationEvidence, row.preparation_id)
        if not evidence or evidence.digest != _digest(evidence.content):
            continue
        task_id = str(row.task_id)
        generation[task_id] = str(row.preparation_id)
        for initial in evidence.content["initial_results"]:
            revision = initial["test_revision_id"]
            checks[task_id, "test_" + revision.replace("-", "")] = revision
            results[revision] = {"phase": "preparation", "outcome": initial["outcome"]}

    run = session.scalar(
        select(ExecutionRun).where(
            ExecutionRun.project_id == project_id, ExecutionRun.change_id == change_id
        )
    )
    if not run:
        return results
    reservations, selected = {}, {}
    final_ids = []
    for event in run.events:
        action = event["action"]
        task_id = event.get("task_id")
        if action == "final_tests_started":
            final_ids = []
        elif action == "final_tests_failed":
            final_ids = (
                event.get("all_receipt_ids", [])
                if set(event.get("preparation_ids", [])) >= set(generation.values())
                else []
            )
        elif action == "final_tests_verified":
            final_ids = (
                event["receipt_ids"]
                if set(event["preparation_ids"]) >= set(generation.values())
                else []
            )
        elif task_id in generation:
            if action == "reserved":
                reservations[task_id] = event.get("test_preparation_id")
                selected.pop(task_id, None)
            elif action == "recovery_rechecked" and event["preparation_id"] == generation[task_id]:
                selected[task_id] = ("recheck", event["receipt_ids"])
            elif action in {"done", "blocked"} and reservations.get(task_id) == generation[task_id]:
                if event.get("phase") == "recheck":
                    continue
                selected[task_id] = ("execution", event.get("receipt_ids", []))

    phases = {rid: phase for phase, ids in selected.values() for rid in ids}
    if run.status in {"completed", "blocked"}:
        phases.update(dict.fromkeys(final_ids, "final"))
    if not phases:
        return results
    for receipt in session.scalars(
        select(ExecutionReceipt).where(
            ExecutionReceipt.run_id == run.run_id, ExecutionReceipt.receipt_id.in_(list(phases))
        )
    ):
        revision = checks.get((str(receipt.task_id), receipt.content.get("checkId")))
        if not revision or receipt.digest != final_validation_digest(receipt.content):
            continue
        if results[revision]["phase"] != "final":
            results[revision] = {
                "phase": phases[str(receipt.receipt_id)],
                "outcome": receipt.content["outcome"],
            }
    return results
