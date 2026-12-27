"""Trusted-host final candidate, revalidation and atomic acceptance/archive."""

from datetime import UTC, date, datetime
from uuid import UUID

from sqlalchemy import select

from mcp_sdd.db import models
from mcp_sdd.db.models import (
    ArchiveRecord,
    ExecutionReceipt,
    ExecutionRun,
    FinalCandidate,
    Task,
    VerificationReport,
)
from mcp_sdd.db.repositories.core import SqlAlchemyCoreRepository
from mcp_sdd.domain.core import DomainError
from mcp_sdd.domain.errors import VERSION_CONFLICT
from mcp_sdd.final_validation import final_validation_digest
from mcp_sdd.workspace_snapshot import workspace_digest


def _json(value):
    if isinstance(value, datetime):
        return value.astimezone(UTC).isoformat()
    if isinstance(value, (UUID, date)):
        return str(value)
    if isinstance(value, dict):
        return {str(k): _json(v) for k, v in value.items()}
    if isinstance(value, (tuple, list)):
        return [_json(v) for v in value]
    return value


def artifact_graph(session, project_id, change_id):
    graph = {}
    task_ids = select(Task.task_id).where(
        Task.project_id == project_id, Task.change_id == change_id
    )
    # All canonical change-scoped content, not just versions or the current report.
    for name in models.__all__:
        model = getattr(models, name)
        if name in {"ExecutionRun", "FinalCandidate", "ArchiveRecord", "HumanValidationEvent"}:
            continue
        if name == "Project":
            query = select(model).where(model.project_id == project_id)
        elif hasattr(model, "change_id") and hasattr(model, "project_id"):
            query = select(model).where(
                model.project_id == project_id, model.change_id == change_id
            )
        elif name in {"TestDefinition", "TestPreparation"}:
            query = select(model).where(model.task_id.in_(task_ids))
        elif name == "TestRevision":
            query = select(model).join(models.TestDefinition).where(
                models.TestDefinition.task_id.in_(task_ids)
            )
        elif name == "TestPreparationEvidence":
            query = select(model).join(models.TestPreparation).where(
                models.TestPreparation.task_id.in_(task_ids)
            )
        elif hasattr(model, "task_id") and hasattr(model, "project_id"):
            query = select(model).where(model.project_id == project_id, model.task_id.in_(task_ids))
        else:
            continue
        values = []
        for item in session.scalars(query.order_by(*model.__table__.primary_key.columns)):
            values.append(
                {
                    column.name: _json(getattr(item, column.key))
                    for column in model.__table__.columns
                }
            )
        graph[name] = values
    return graph


def current_candidate_content(session, run, report_id):
    approval = SqlAlchemyCoreRepository(session)._require_current_requirement_approval(
        run.project_id, run.change_id
    )
    from mcp_sdd.verification_preparation import TestPreparationService

    preparation = TestPreparationService(session)
    for task in session.scalars(select(Task).where(
        Task.project_id == run.project_id, Task.change_id == run.change_id, Task.status == "done"
    )):
        preparation.require_prepared(run.project_id, run.change_id, task.task_id,
                                     run.workspace, run.configuration_digest)
    final_event = next((event for event in reversed(run.events)
                        if event["action"].startswith("final_tests_")), None)
    if (final_event is None or final_event["action"] != "final_tests_verified"
            or final_event.get("workspace_digest")
            != workspace_digest(run.workspace, run.snapshot_paths)):
        raise ValueError("Final prepared tests must pass on the current workspace")
    graph = artifact_graph(session, run.project_id, run.change_id)
    return {
        "schema": 1,
        "run_id": str(run.run_id),
        "report_id": str(report_id),
        "requirement_approval_id": str(approval.human_validation_event_id),
        "configuration_digest": run.configuration_digest,
        "workspace": run.workspace,
        "workspace_snapshot_sha256": workspace_digest(run.workspace, run.snapshot_paths),
        **({"workspace_snapshot_paths": run.snapshot_paths} if run.snapshot_paths else {}),
        "artifacts": graph,
    }


def prepare_candidate(session, run):
    existing = session.scalar(
        select(ArchiveRecord).where(
            ArchiveRecord.project_id == run.project_id,
            ArchiveRecord.change_id == run.change_id,
            ArchiveRecord.status == "archived",
        )
    )
    if existing is not None:
        cid = existing.archive_metadata_json.get("candidate_id")
        candidate = session.get(FinalCandidate, UUID(cid)) if cid else None
        if candidate is None:
            raise ValueError("Archived change has no host candidate")
        return candidate
    repo = SqlAlchemyCoreRepository(session)
    repo._require_current_requirement_approval(run.project_id, run.change_id)
    tasks = session.scalars(
        select(Task).where(Task.project_id == run.project_id, Task.change_id == run.change_id)
    ).all()
    if (
        run.status != "completed"
        or not tasks
        or any(t.status not in {"done", "rejected"} for t in tasks)
    ):
        raise ValueError("All scheduler tasks must be completed")
    receipts = session.scalars(
        select(ExecutionReceipt).where(ExecutionReceipt.run_id == run.run_id)
    ).all()
    if any(
        t.status == "done"
        and not any(
            r.task_id == t.task_id and r.content.get("outcome") == "passed" for r in receipts
        )
        for t in tasks
    ):
        raise ValueError("Every task needs a trusted receipt")
    if not receipts:
        raise ValueError("At least one validated task with checks is required")
    latest = max(receipts, key=lambda r: r.fence)
    if (workspace_digest(run.workspace, run.snapshot_paths)
            != latest.content["workspaceSnapshotSha256"]):
        raise ValueError("Workspace changed after the final checks; rerun checks before validation")
    report = session.scalar(
        select(VerificationReport).where(
            VerificationReport.project_id == run.project_id,
            VerificationReport.change_id == run.change_id,
            VerificationReport.report_key == f"HOST-{run.run_id}",
        )
    )
    if report is None:
        report = VerificationReport(
            project_id=run.project_id,
            change_id=run.change_id,
            report_key=f"HOST-{run.run_id}",
            title="Host execution verification",
            status="passed",
            summary=f"{len(tasks)} tasks completed with trusted host checks",
            verified_by="trusted-host-broker",
            completed_at=datetime.now(UTC),
            metadata_json={
                "execution_run_id": str(run.run_id),
                "receipt_ids": sorted(str(r.receipt_id) for r in receipts),
            },
        )
        session.add(report)
        session.flush()
    content = current_candidate_content(session, run, report.verification_report_id)
    digest = final_validation_digest(content)
    candidate = session.scalar(
        select(FinalCandidate)
        .where(
            FinalCandidate.change_id == run.change_id,
            FinalCandidate.digest == digest,
        )
        .limit(1)
    )
    if candidate is None:
        candidate = FinalCandidate(
            project_id=run.project_id,
            change_id=run.change_id,
            report_id=report.verification_report_id,
            content=content,
            digest=digest,
        )
        session.add(candidate)
        session.flush()
    return candidate


def validate_candidate(session, candidate):
    run = session.get(ExecutionRun, UUID(candidate.content["run_id"]))
    try:
        valid = (run is not None and run.status == "completed"
                 and final_validation_digest(candidate.content) == candidate.digest
                 and final_validation_digest(current_candidate_content(
                     session, run, candidate.report_id)) == candidate.digest)
    except (ValueError, OSError):
        valid = False
    if not valid:
        raise DomainError(VERSION_CONFLICT, "Final candidate changed after review")


def archive_candidate(session, candidate, actor):
    validate_candidate(session, candidate)
    repo = SqlAlchemyCoreRepository(session)
    change = repo._lock_governed_change(candidate.project_id, candidate.change_id)
    archive = ArchiveRecord(
        project_id=candidate.project_id,
        change_id=candidate.change_id,
        verification_report_id=candidate.report_id,
        status="archived",
        summary="Accepted immutable host candidate",
        archived_by=actor,
        archive_metadata_json={
            "candidate_id": str(candidate.candidate_id),
            "candidate_digest": candidate.digest,
        },
    )
    session.add(archive)
    change.status = "archived"
    change.current_version += 1
    session.flush()
    return archive
