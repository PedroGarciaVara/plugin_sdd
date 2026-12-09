"""Prepare and inspect a disposable 1→2→6 SDD model-run fixture.

Only accepts MCP_SDD_TEST_DATABASE_URL pointing at mcp_sdd_test_*.
The `approve` action uses a synthetic principal in this disposable database.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from uuid import UUID, uuid4

from sqlalchemy import create_engine, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from mcp_sdd.api.change_tools import create_change
from mcp_sdd.api.project_tools import register_project
from mcp_sdd.db.models import Requirement, Specification, Task, TaskPlan
from mcp_sdd.db.repositories.core import SqlAlchemyCoreRepository
from mcp_sdd.db.repositories.governance import SqlAlchemyGovernanceRepository
from mcp_sdd.host_decisions import HostDecisionService, HostPrincipal


def _database_url() -> str:
    url = os.environ.get("MCP_SDD_TEST_DATABASE_URL", "")
    parsed = make_url(url) if url else None
    if not parsed or parsed.get_backend_name() != "postgresql":
        raise RuntimeError("Set MCP_SDD_TEST_DATABASE_URL to a disposable PostgreSQL database")
    if not (parsed.database or "").startswith("mcp_sdd_test_"):
        raise RuntimeError("Refusing a database without the mcp_sdd_test_ prefix")
    return url


def _ok(response):
    if not response.ok:
        raise RuntimeError(f"Fixture setup failed: {response.error}")
    return response


def main() -> None:
    action = sys.argv[1]
    url = _database_url()
    engine = create_engine(url, pool_pre_ping=True)
    try:
        with Session(engine, autoflush=False, expire_on_commit=False) as session:
            if action == "seed":
                workspace = Path(sys.argv[2]).resolve(strict=True)
                suffix = uuid4().hex[:10]
                project_name = workspace.name
                project = _ok(register_project({
                    "name": project_name,
                    "local_path": str(workspace),
                    "gitlab_repository_url": f"https://gitlab.example.test/crud/{suffix}.git",
                    "idempotency_key": f"crud-project-{suffix}",
                }, repository=SqlAlchemyCoreRepository(session)))
                change = _ok(create_change({
                    "project_id": str(project.project_id),
                    "change_key": f"CRUD-{suffix}",
                    "title": "Prueba de repositorio SDD con dos specs y seis tareas",
                    "objective": "Probar persistencia y delegación de modelos SDD",
                    "idempotency_key": f"crud-change-{suffix}",
                }, repository=SqlAlchemyGovernanceRepository(session)))
                session.commit()
                print(json.dumps({
                    "project_name": project_name, "project_id": str(project.project_id),
                    "change_id": str(change.change_id), "change_key": f"CRUD-{suffix}",
                    "suffix": suffix, "workspace": str(workspace),
                }))
                return
            fixture = json.loads(Path(sys.argv[2]).read_text())
            project_id = UUID(fixture["project_id"])
            change_id = UUID(fixture["change_id"])
            requirements = session.scalars(select(Requirement).where(
                Requirement.project_id == project_id,
                Requirement.change_id == change_id,
            )).all()
            specs = session.scalars(select(Specification).where(
                Specification.project_id == project_id,
                Specification.change_id == change_id,
            ).order_by(Specification.spec_key)).all()
            plans = session.scalars(select(TaskPlan).where(
                TaskPlan.project_id == project_id,
                TaskPlan.change_id == change_id,
            ).order_by(TaskPlan.plan_key)).all()
            tasks = session.scalars(select(Task).where(
                Task.project_id == project_id,
                Task.change_id == change_id,
            ).order_by(Task.task_key)).all()
            if action == "approve":
                if len(requirements) != 1:
                    raise RuntimeError("Expected exactly one requirement for synthetic approval")
                item = requirements[0]
                event_id = HostDecisionService(
                    session, HostPrincipal("synthetic-disposable-crud-test")
                ).approve_requirements(
                    project_id, change_id, {item.requirement_id: item.current_version}
                )
                session.commit()
                print(json.dumps({
                    "requirement_id": str(item.requirement_id),
                    "requirement_version": item.current_version,
                    "approval_event_id": str(event_id),
                }))
                return
            if action != "inspect":
                raise RuntimeError(f"Unknown action: {action}")
            idempotency = session.execute(text("""
                SELECT tool_name, idempotency_key, artifact_id, current_version, created_at
                FROM core.idempotency_record WHERE project_id = :project_id
                ORDER BY created_at, idempotency_record_id
            """), {"project_id": project_id}).mappings().all()
            audit = session.execute(text("""
                SELECT tool, artifact_id, artifact_version_id, result, error_code, created_at
                FROM core.audit_log WHERE project_id = :project_id
                ORDER BY created_at, audit_log_id
            """), {"project_id": project_id}).mappings().all()
            human_events = session.execute(text("""
                SELECT tool, phase, actor_logical, result, artifact_ids_json,
                    artifact_versions_json, created_at
                FROM core.human_validation_event
                WHERE project_id = :project_id AND change_id = :change_id
                ORDER BY created_at, human_validation_event_id
            """), {"project_id": project_id, "change_id": change_id}).mappings().all()
            print(json.dumps({
                "requirements": [{
                    "id": str(item.requirement_id), "key": item.requirement_key,
                    "title": item.title, "description": item.description,
                    "version": item.current_version,
                } for item in requirements],
                "specifications": [{
                    "id": str(item.specification_id), "key": item.spec_key,
                    "title": item.title, "body": item.text_markdown,
                    "status": item.status, "version": item.current_version,
                    "requirement_ids": item.metadata_json.get("requirement_ids", []),
                    "metadata_json": item.metadata_json,
                } for item in specs],
                "plans": [{
                    "id": str(item.task_plan_id), "key": item.plan_key,
                    "specification_id": str(item.specification_id),
                    "status": item.status,
                } for item in plans],
                "tasks": [{
                    "id": str(item.task_id), "key": item.task_key,
                    "title": item.title, "objective": item.objective,
                    "version": item.current_version,
                    "specification_id": str(item.specification_id),
                    "task_plan_id": str(item.task_plan_id),
                    "input_artifacts": item.input_artifacts,
                    "expected_outputs": item.expected_outputs,
                    "in_scope": item.in_scope,
                    "out_of_scope": item.out_of_scope,
                    "required_skills": item.required_skills,
                    "implementation_notes": item.implementation_notes,
                    "acceptance_checks": item.acceptance_checks,
                    "failure_handling": item.failure_handling,
                    "traceability": item.traceability,
                    "code_examples": item.code_examples,
                } for item in tasks],
                "traces": {
                    "idempotency": [{
                        "tool": item.tool_name,
                        "key": item.idempotency_key,
                        "artifact_id": str(item.artifact_id) if item.artifact_id else None,
                        "version": item.current_version,
                        "created_at": item.created_at.isoformat(),
                    } for item in idempotency],
                    "audit": [{
                        "tool": item.tool,
                        "artifact_id": str(item.artifact_id) if item.artifact_id else None,
                        "version_id": str(item.artifact_version_id) if item.artifact_version_id else None,
                        "result": item.result,
                        "error_code": item.error_code,
                        "created_at": item.created_at.isoformat(),
                    } for item in audit],
                    "human_events": [{
                        "tool": item.tool,
                        "phase": item.phase,
                        "actor": item.actor_logical,
                        "result": item.result,
                        "artifact_ids": item.artifact_ids_json,
                        "artifact_versions": item.artifact_versions_json,
                        "created_at": item.created_at.isoformat(),
                    } for item in human_events],
                },
            }))
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
