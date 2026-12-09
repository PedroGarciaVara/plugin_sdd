"""Seed a real approved task in an explicitly named disposable PostgreSQL DB."""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from uuid import uuid4

from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from mcp_sdd.api.change_tools import create_change
from mcp_sdd.api.design_task_tools import create_task, create_task_plan
from mcp_sdd.api.governance_tools import approve_specification, approve_task_plan
from mcp_sdd.api.project_tools import register_project
from mcp_sdd.api.spec_tools import create_requirement, create_specification
from mcp_sdd.db.repositories.core import SqlAlchemyCoreRepository
from mcp_sdd.db.repositories.design_task import SqlAlchemyDesignTaskRepository
from mcp_sdd.db.repositories.governance import SqlAlchemyGovernanceRepository
from mcp_sdd.db.repositories.spec import SqlAlchemySpecRepository
from mcp_sdd.host_decisions import HostDecisionService, HostPrincipal


def ok(response):
    if not response.ok:
        raise RuntimeError(f"Fixture write failed: {response.error}")
    return response


def main() -> None:
    url = os.environ.get("MCP_SDD_TEST_DATABASE_URL")
    if not url or make_url(url).get_backend_name() != "postgresql":
        raise RuntimeError("Set MCP_SDD_TEST_DATABASE_URL to a disposable PostgreSQL database")
    if not (make_url(url).database or "").startswith("mcp_sdd_test_"):
        raise RuntimeError("Refusing a database without the mcp_sdd_test_ prefix")
    workspace = Path(sys.argv[1]).resolve(strict=True)
    suffix = uuid4().hex[:10]
    project_name = f"sdd-live-check-{suffix}"
    engine = create_engine(url, pool_pre_ping=True)
    try:
        with Session(engine, autoflush=False, expire_on_commit=False) as session:
            core = SqlAlchemyCoreRepository(session)
            spec = SqlAlchemySpecRepository(session)
            governance = SqlAlchemyGovernanceRepository(session)
            tasks = SqlAlchemyDesignTaskRepository(session)
            project = ok(register_project({
                "name": project_name,
                "local_path": str(workspace),
                "gitlab_repository_url": f"https://gitlab.example.test/sdd/{suffix}.git",
                "idempotency_key": f"project-{suffix}",
            }, repository=core))
            locator = {"project_id": str(project.project_id)}
            change = ok(create_change({
                **locator, "change_key": f"CHECK-{suffix}",
                "title": "Isolated check transport smoke",
                "objective": "Run a preconfigured read-only check through execute-agent",
                "idempotency_key": f"change-{suffix}",
            }, repository=governance))
            change_id = str(change.change_id)
            requirement = ok(create_requirement({
                **locator, "change_id": change_id,
                "requirement_key": f"REQ-{suffix}",
                "title": "Prove an observed isolated check",
                "description": "An approved task must call a host-defined check and retain its receipt.",
                "idempotency_key": f"req-{suffix}",
            }, repository=spec))
            requirement_id = requirement.artifacts[0].artifact_id
            HostDecisionService(session, HostPrincipal("synthetic-disposable-test")).approve_requirements(
                project.project_id, change.change_id,
                {requirement_id: requirement.artifacts[0].current_version},
            )
            specification = ok(create_specification({
                **locator, "change_id": change_id,
                "spec_key": f"SPEC-{suffix}", "title": "Check receipt specification",
                "requirement_ids": [str(requirement_id)],
                "idempotency_key": f"spec-{suffix}",
            }, repository=spec))
            specification_id = str(specification.artifacts[0].artifact_id)
            ok(approve_specification({
                **locator, "change_id": change_id,
                "specification_id": specification_id,
                "expected_version": specification.artifacts[0].current_version,
                "idempotency_key": f"spec-approval-{suffix}",
            }, repository=governance))
            plan = ok(create_task_plan({
                **locator, "change_id": change_id,
                "specification_id": specification_id,
                "plan_key": f"PLAN-{suffix}", "title": "Isolated check plan",
                "objective": "Run the configured probe check without editing files",
                "idempotency_key": f"plan-{suffix}",
            }, repository=tasks))
            plan_id = str(plan.artifacts[0].artifact_id)
            ok(approve_task_plan({
                **locator, "change_id": change_id,
                "task_plan_id": plan_id,
                "expected_version": plan.artifacts[0].current_version,
                "idempotency_key": f"plan-approval-{suffix}",
            }, repository=governance))
            task = ok(create_task({
                **locator, "change_id": change_id,
                "task_plan_id": plan_id, "specification_id": specification_id,
                "task_key": f"TASK-{suffix}", "title": "Run configured isolated probe",
                "objective": "Call sdd_execute_check with check_id probe; report its actual receipt. Do not edit files.",
                "input_artifacts": [{"name": "approved check specification"}],
                "expected_outputs": [{"name": "isolated execution receipt"}],
                "acceptance_checks": ["A passed receipt from the host-defined probe check"],
                "traceability": [{"requirement": f"REQ-{suffix}"}],
                "idempotency_key": f"task-{suffix}",
            }, repository=tasks))
            session.commit()
            print(json.dumps({
                "project_name": project_name, "project_id": str(project.project_id),
                "change_id": change_id, "task_id": str(task.artifacts[0].artifact_id),
                "task_key": f"TASK-{suffix}", "workspace": str(workspace),
            }))
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
