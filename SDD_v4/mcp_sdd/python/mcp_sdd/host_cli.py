"""Private, one-shot bridge for a human-operated editor host.

This module is deliberately absent from the MCP tool catalog. The editor must
authenticate its user and display the snapshot before sending a decision.
"""

from __future__ import annotations

import json
import os
import sys
from collections.abc import Iterator
from contextlib import contextmanager
from uuid import UUID

from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from mcp_sdd.db.models import Change, Project, Requirement, VerificationReport
from mcp_sdd.db.repositories.core import SqlAlchemyCoreRepository
from mcp_sdd.db.session import create_session_factory, session_scope
from mcp_sdd.domain.core import DomainError
from mcp_sdd.final_validation import final_validation_digest, final_validation_snapshot
from mcp_sdd.host_decisions import HostDecisionService, HostPrincipal


@contextmanager
def _host_session_scope() -> Iterator[Session]:
    database_url = os.environ.get("MCP_SDD_HOST_DATABASE_URL", "").strip()
    if not database_url:
        raise RuntimeError("MCP_SDD_HOST_DATABASE_URL must configure the dedicated host role")
    engine = create_engine(database_url, pool_pre_ping=True)
    try:
        with session_scope(create_session_factory(engine)) as session:
            yield session
    finally:
        engine.dispose()


def _uuid(value: object) -> UUID:
    if not isinstance(value, str):
        raise ValueError("UUID inválido")
    return UUID(value)


def _project(session, project_name: object) -> Project:
    if not isinstance(project_name, str) or not project_name.strip():
        raise ValueError("Proyecto inválido")
    project = session.scalar(select(Project).where(Project.name == project_name))
    if project is None:
        raise ValueError("Proyecto no encontrado")
    return project


def _change(session, project: Project, change_id: object) -> Change:
    change = session.scalar(
        select(Change).where(
            Change.project_id == project.project_id,
            Change.change_id == _uuid(change_id),
        )
    )
    if change is None:
        raise ValueError("Cambio no encontrado en el proyecto")
    return change


def _report_view(session, report: VerificationReport) -> dict[str, object]:
    snapshot = final_validation_snapshot(session, report)
    return {**snapshot, "validation_digest": final_validation_digest(snapshot)}


def handle(payload: dict[str, object]) -> dict[str, object]:
    action = payload.get("action")
    with _host_session_scope() as session:
        if action == "list_projects":
            projects = session.scalars(
                select(Project).where(Project.status == "active").order_by(Project.name)
            ).all()
            return {
                "projects": [
                    {
                        "name": item.name,
                        "local_path": item.local_path,
                    }
                    for item in projects
                ]
            }
        project = _project(session, payload.get("project_name"))
        if action == "list_changes":
            changes = session.scalars(
                select(Change)
                .where(
                    Change.project_id == project.project_id,
                )
                .order_by(Change.change_key)
            ).all()
            return {
                "changes": [
                    {
                        "change_id": str(item.change_id),
                        "change_key": item.change_key,
                        "title": item.title,
                        "status": item.status,
                    }
                    for item in changes
                ]
            }

        change = _change(session, project, payload.get("change_id"))
        if action == "reject_task":
            from mcp_sdd.api.design_task_tools import update_task_status
            from mcp_sdd.db.repositories.design_task import SqlAlchemyDesignTaskRepository

            reason = payload.get("rejection_reason")
            if not isinstance(reason, str) or not reason.strip() or len(reason) > 2000:
                raise ValueError("Explain why this task is no longer necessary (1-2000 characters)")
            response = update_task_status(
                {
                    "project_id": str(project.project_id),
                    "change_id": str(change.change_id),
                    "task_id": payload.get("task_id"),
                    "status": "rejected",
                    "expected_version": payload.get("expected_version"),
                    "rejection_reason": reason,
                    "idempotency_key": (
                        f"reject:{payload.get('task_id')}:{payload.get('expected_version')}"
                    ),
                },
                repository=SqlAlchemyDesignTaskRepository(session),
            )
            if not response.ok:
                raise ValueError(response.message or "Task rejection failed")
            return {"task_id": payload.get("task_id"), "status": "rejected"}
        if isinstance(action, str) and action.startswith("test_preparation_"):
            from mcp_sdd.execution_access import verify_execution_access
            from mcp_sdd.verification_preparation import TestPreparationService

            verify_execution_access(session)
            service = TestPreparationService(session)
            ids = (project.project_id, change.change_id, _uuid(payload.get("task_id")))
            if action == "test_preparation_acquire":
                return service.acquire(*ids, payload.get("owner"), payload.get("workspace"),
                                       payload.get("configuration_digest"))
            if action == "test_preparation_status":
                return service.status(*ids, payload.get("workspace"),
                                      payload.get("configuration_digest"))
            if action == "test_preparation_reconcile":
                return service.reconcile(*ids, payload.get("generation"))
            ownership = (payload.get("owner"), payload.get("generation"))
            if action == "test_preparation_renew":
                return service.renew(*ids, *ownership)
            if action == "test_preparation_block":
                return service.block(*ids, *ownership, payload.get("reason"))
            if action == "test_preparation_seal":
                return service.seal(*ids, *ownership, payload.get("artifacts"),
                                    payload.get("initial_results"),
                                    payload.get("author_session_id"))
            raise ValueError("Test preparation action not allowed")
        if action == "verify_test_catalog":
            from mcp_sdd.verification_catalog import TestCatalogService

            SqlAlchemyCoreRepository(session)._require_current_requirement_approval(
                project.project_id, change.change_id
            )
            spec_id = payload.get("specification_id")
            return TestCatalogService(session).verify_change(
                project.project_id, change.change_id, _uuid(spec_id) if spec_id else None
            )
        if action == "revise_task_plan":
            from mcp_sdd.execution_access import verify_execution_access
            from mcp_sdd.planning import PlanningService

            verify_execution_access(session)
            return PlanningService(session).revise_plan(
                project.project_id, change.change_id, _uuid(payload.get("specification_id")),
                expected_digest=payload["expected_specification_digest"],
                prior_digest=payload["prior_specification_digest"],
                plan_version=payload["expected_plan_version"],
                task_id=_uuid(payload.get("task_id")),
                task_version=payload["expected_task_version"],
                outputs=payload["outputs"], criteria=payload["criteria"],
            )
        if action in {"validate_specification", "verify_task_plans"}:
            from mcp_sdd.planning import PlanningService, specification_digest

            service = PlanningService(session)
            spec = service.specification(
                project.project_id, change.change_id, payload.get("specification_id")
            )
            if action == "verify_task_plans":
                return service.verify(
                    project.project_id,
                    change.change_id,
                    spec.specification_id,
                    payload.get("expected_specification_digest"),
                )
            if spec.current_version != payload.get("expected_version"):
                raise ValueError("Specification version changed; refresh the canvas")
            if spec.status != "approved":
                from mcp_sdd.api.governance_tools import approve_specification

                response = approve_specification(
                    {
                        "project_id": str(project.project_id),
                        "change_id": str(change.change_id),
                        "specification_id": str(spec.specification_id),
                        "expected_version": spec.current_version,
                        "idempotency_key": (
                            f"host-spec:{spec.specification_id}:{spec.current_version}"
                        ),
                    },
                    repository=service,
                )
                if not response.ok:
                    raise ValueError(response.message or "Specification validation failed")
            return {
                "specification_id": str(spec.specification_id),
                "current_version": spec.current_version,
                "specification_digest": specification_digest(spec),
            }
        if isinstance(action, str) and action.startswith("execution_"):
            from mcp_sdd.execution import ExecutionService

            service = ExecutionService(session)
            ids = (project.project_id, change.change_id)
            if action in {"execution_recovery_begin", "execution_recovery_decide",
                          "execution_recovery_refresh"}:
                from mcp_sdd.execution_access import verify_execution_access
                from mcp_sdd.recovery import RecoveryService

                verify_execution_access(session)
                if action == "execution_recovery_refresh":
                    return RecoveryService(session).refresh(*ids, payload)
                return RecoveryService(session).recover(
                    *ids, payload, decide=action == "execution_recovery_decide"
                )
            if action == "execution_start":
                from mcp_sdd.execution_access import verify_execution_access

                verify_execution_access(session)
                return service.start(
                    *ids,
                    payload.get("workspace"),
                    payload.get("configuration_digest"),
                    payload.get("snapshot_paths"),
                )
            if action == "execution_retry_pending":
                from mcp_sdd.execution_access import verify_execution_access

                verify_execution_access(session)
                return service.retry_pending(
                    *ids,
                    payload.get("workspace"),
                    payload.get("configuration_digest"),
                    payload.get("snapshot_paths"),
                )
            if action == "execution_preflight":
                service._require_current_requirement_approval(*ids)
                from mcp_sdd.db.models import Task
                from mcp_sdd.verification_preparation import TestPreparationService

                tasks = session.scalars(
                    select(Task).where(Task.project_id == ids[0], Task.change_id == ids[1])
                ).all()
                return {
                    "workspace": project.local_path,
                    "tasks": [
                        {**service._mapping(t),
                         "revalidate": TestPreparationService(session).revalidation_allowed(t)}
                        for t in tasks
                    ],
                }
            if action == "execution_test_results":
                from mcp_sdd.verification_results import current_test_results

                return current_test_results(session, *ids, _uuid(payload.get("specification_id")))
            if action == "execution_recovery_history":
                task_id = str(_uuid(payload.get("task_id")))
                run = service._run(*ids)
                return [
                    {key: value for key, value in event.items() if key != "before"}
                    for event in run.events
                    if event.get("task_id") == task_id and (
                        event["action"].startswith("recovery_")
                        or event["action"] in {"done", "blocked", "rejected_out_of_scope"}
                    )
                ]
            if action == "execution_status":
                return service.view(service._run(*ids))
            if action == "execution_acquire":
                return service.acquire(*ids, payload.get("owner"))
            if action == "execution_renew":
                return service.renew(*ids, payload.get("owner"), payload.get("fence"))
            if action == "execution_begin_final_checks":
                return service.begin_final_checks(*ids)
            if action == "execution_fail_final_checks":
                return service.fail_final_checks(
                    *ids, payload.get("reason"), payload.get("receipts"), payload.get("fence")
                )
            if action == "execution_final_checks":
                return service.final_checks(
                    *ids, payload.get("receipts"), fence=payload.get("fence")
                )
            if action == "execution_finish":
                return service.finish(
                    *ids,
                    payload.get("owner"),
                    payload.get("fence"),
                    payload.get("task_version"),
                    payload.get("receipts"),
                )
            if action == "execution_submitted":
                return service.submitted(
                    *ids, payload.get("owner"), payload.get("fence"), payload.get("task_version")
                )
            if action == "execution_stop":
                return service.stop(
                    *ids,
                    payload.get("owner"),
                    payload.get("fence"),
                    payload.get("reason"),
                    payload.get("failed_receipts"),
                )
            if action == "execution_reconcile":
                return service.reconcile(*ids, payload.get("fence"))
            raise ValueError("Execution action not allowed")
        if action in {"snapshot_requirements", "approve_requirements", "revoke_requirements"}:
            requirements = session.scalars(
                select(Requirement)
                .where(
                    Requirement.project_id == project.project_id,
                    Requirement.change_id == change.change_id,
                )
                .order_by(Requirement.requirement_key)
            ).all()
            versions = {str(item.requirement_id): item.current_version for item in requirements}
            if action == "snapshot_requirements":
                from mcp_sdd.db.models import ExecutionRun
                from mcp_sdd.execution import awaiting_final_acceptance

                run = session.scalar(select(ExecutionRun).where(
                    ExecutionRun.project_id == project.project_id,
                    ExecutionRun.change_id == change.change_id,
                ))
                approval_status = "approved"
                try:
                    SqlAlchemyCoreRepository(session)._require_current_requirement_approval(
                        project.project_id, change.change_id
                    )
                except DomainError as error:
                    if error.error_code != "HUMAN_VALIDATION_REQUIRED":
                        raise
                    approval_status = "pending"
                return {
                    "approval_status": approval_status,
                    "final_pending": awaiting_final_acceptance(run, change),
                    "project_id": str(project.project_id),
                    "project_name": project.name,
                    "change_id": str(change.change_id),
                    "change_key": change.change_key,
                    "change_title": change.title,
                    "change_version": change.current_version,
                    "requirements": [
                        {
                            "requirement_id": str(item.requirement_id),
                            "requirement_key": item.requirement_key,
                            "title": item.title,
                            "description": item.description,
                            "version": item.current_version,
                        }
                        for item in requirements
                    ],
                }
            supplied = payload.get("expected_versions")
            if not isinstance(supplied, dict) or supplied != versions:
                raise ValueError("Las versiones mostradas han cambiado")
            user_id = os.environ.get("MCP_SDD_HOST_USER_ID", "")
            service = HostDecisionService(session, HostPrincipal(user_id))
            decision = (
                service.revoke_requirements
                if action == "revoke_requirements"
                else service.approve_requirements
            )
            event_id = decision(
                project.project_id,
                change.change_id,
                {UUID(key): value for key, value in versions.items()},
            )
            return {"event_id": str(event_id)}

        if action in {"snapshot_final", "accept_final_validation"}:
            from pathlib import Path

            from mcp_sdd.candidates import prepare_candidate
            from mcp_sdd.db.models import ExecutionRun

            run = session.scalar(
                select(ExecutionRun).where(
                    ExecutionRun.project_id == project.project_id,
                    ExecutionRun.change_id == change.change_id,
                )
            )
            if run is not None:
                if (
                    payload.get("current_configuration_digest") != run.configuration_digest
                    or not isinstance(payload.get("current_workspace"), str)
                    or str(Path(payload["current_workspace"]).resolve()) != run.workspace
                ):
                    raise ValueError(
                        "Activate the same unchanged harness before "
                        "reviewing/accepting this candidate"
                    )
                if action == "snapshot_final":
                    prepare_candidate(session, run)
            reports = session.scalars(
                select(VerificationReport)
                .where(
                    VerificationReport.project_id == project.project_id,
                    VerificationReport.change_id == change.change_id,
                    VerificationReport.status == "passed",
                )
                .order_by(VerificationReport.report_key)
            ).all()
            if action == "snapshot_final":
                return {
                    "project_id": str(project.project_id),
                    "project_name": project.name,
                    "change_id": str(change.change_id),
                    "change_key": change.change_key,
                    "change_title": change.title,
                    "change_version": change.current_version,
                    "reports": [_report_view(session, item) for item in reports],
                }
            report_id = _uuid(payload.get("report_id"))
            report_version = payload.get("expected_report_version")
            change_version = payload.get("expected_change_version")
            validation_digest = payload.get("expected_validation_digest")
            if (
                type(report_version) is not int
                or type(change_version) is not int
                or not isinstance(validation_digest, str)
            ):
                raise ValueError("Versiones inválidas")
            user_id = os.environ.get("MCP_SDD_HOST_USER_ID", "")
            event_id = HostDecisionService(session, HostPrincipal(user_id)).accept_final_validation(
                project.project_id,
                change.change_id,
                report_id,
                expected_report_version=report_version,
                expected_change_version=change_version,
                expected_validation_digest=validation_digest,
            )
            return {"event_id": str(event_id)}
        raise ValueError("Acción no permitida")


def main() -> None:
    try:
        payload = json.loads(sys.stdin.read(2_000_001))
        if not isinstance(payload, dict):
            raise ValueError("Petición inválida")
        result = handle(payload)
        print(json.dumps({"ok": True, "data": result}, ensure_ascii=False))
    except (ValueError, DomainError) as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False))
        raise SystemExit(1) from None
    except Exception as exc:
        original = getattr(exc, "orig", None)
        diagnostic = {
            "action": payload.get("action") if isinstance(payload, dict) else None,
            "exception_type": type(exc).__name__,
        }
        sqlstate = getattr(original, "sqlstate", None)
        if isinstance(sqlstate, str) and len(sqlstate) <= 8:
            diagnostic["sqlstate"] = sqlstate
        constraint = getattr(getattr(original, "diag", None), "constraint_name", None)
        if isinstance(constraint, str) and len(constraint) <= 128:
            diagnostic["constraint"] = constraint
        print(json.dumps(diagnostic, ensure_ascii=True), file=sys.stderr)
        print(json.dumps({"ok": False, "error": "Error interno del puente de decisiones"}))
        raise SystemExit(1) from None


if __name__ == "__main__":
    main()
