"""Private, one-shot Node host bridge. No approval or closure operations."""

import asyncio
import json
import os
import sys
from pathlib import Path
from uuid import UUID

from advisors import Advisors
from copilot import CopilotClient, RuntimeConnection
from copilot._generated.rpc import (
    PermissionDecisionApproveOnce,
    PermissionDecisionReject,
)
from mcp_scope import ScopeHost
from mcp_sdd.db.models import Change, Project, Task
from mcp_sdd.planning import PlanningService, specification_digest
from mcp_sdd.verification_catalog import TestCatalogService
from recovery import RegistrationUnavailable, run_durable
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session


def prepare(host, request):
    p, c = host.project, host.change
    tid = UUID(request["task_id"])
    with Session(host.engine) as s, s.begin():
        host._lock(s)
        if s.get(Change, c).change_key != "CH-" + request["requirement_id"]:
            raise ValueError("Wrong requirement")
        root = Path(host._workspace(s))
        if (
            Path(s.get(Project, p).local_path).resolve()
            != Path(request["project_root"]).resolve()
        ):
            raise ValueError("Wrong project")
        task = s.get(Task, tid)
        if (
            not task
            or (task.project_id, task.change_id) != (p, c)
            or task.status not in {"ready", "blocked", "test_failed"}
        ):
            raise ValueError("Task unavailable")
        planning = PlanningService(s)
        spec = planning.specification(p, c, task.specification_id)
        planning.verify(p, c, spec.specification_id, specification_digest(spec))
        # An amendment rolls the complete test catalog, including sibling tasks.
        catalog = TestCatalogService(s)
        for item in s.scalars(select(Task).filter_by(task_plan_id=task.task_plan_id)):
            if not catalog.list(p, c, item.task_id):
                catalog.propose(
                    p,
                    c,
                    item.task_id,
                    test_key="implementation",
                    expected_revision=0,
                    request_key=f"initial-{item.task_id}",
                    definition={
                        "description": item.objective,
                        "mode": "script",
                        "runner": "python_unittest",
                        "expected_result": "PASS",
                        "acceptance_checks": item.acceptance_checks,
                        "procedure": [
                            "Verificar entregables y ejecutar la suite del proyecto."
                        ],
                    },
                )
        outputs = [entry["path"] for entry in task.expected_outputs]
        return {
            "repo_dir": str(root),
            "task_id": str(tid),
            "spec": spec.text_markdown,
            "task_text": task.objective,
            "task_revision": task.current_version,
            "spec_version": spec.current_version,
            "model": os.getenv("SDD_REFINEMENT_MODEL", "auto"),
            "skill_directories": [],
            "max_attempts": 2,
            "acceptance_checks": task.acceptance_checks,
            "outputs": outputs,
        }


class LazyClient:
    def __init__(self, root):
        self.root = root
        self.client = None

    async def create_session(self, **kwargs):
        if self.client is None:
            self.client = CopilotClient(
                mode="coding-agent",
                runtime=RuntimeConnection.for_default(),
            )
            await self.client.start()
        return await self.client.create_session(**kwargs)

    async def delete_session(self, sid):
        await self.client.delete_session(sid)


def options(root, outputs, client):
    def permission(req, _):
        if not getattr(req, "managed_approval_required", False) and req.kind in {
            "read",
            "write",
        }:
            path = (
                root / (req.path if req.kind == "read" else req.file_name)
            ).resolve()
            if (
                path.is_relative_to(root)
                and not any(
                    part.startswith(".") for part in path.relative_to(root).parts
                )
                and (req.kind == "read" or path.name not in {"spec.md", "task_plan.md"})
            ):
                return PermissionDecisionApproveOnce()
        return PermissionDecisionReject(
            feedback="Solo archivos del worktree. El host ejecuta las comprobaciones."
        )

    def evidence():
        result = {}
        for name in outputs:
            path = (root / name).resolve()
            if path.is_relative_to(root) and path.is_file():
                result[name] = path.read_bytes()[:16000].decode(errors="replace")
        return result

    advisors = Advisors(client, evidence)
    return {
        "copilot_client": client,
        "review": advisors.review,
        "refine": advisors.refine,
        "propose_scope": advisors.propose_scope,
        "gate_command": [
            sys.executable,
            "-I",
            "-B",
            str(Path(__file__).with_name("output_gate.py")),
            *outputs,
        ],
        "session_options": {
            "on_permission_request": permission,
            "enable_config_discovery": False,
            "skip_custom_instructions": True,
            "enable_file_hooks": False,
        },
    }


def timeline(result):
    """Expose display data only. Keep prompts, file contents and evidence private."""
    steps = []
    for event in result.get("telemetry", []):
        def matches(row, event=event):
            return all(row.get(k) == event[k] for k in ("attempt", "iteration"))

        record = next(filter(matches, result.get("history", [])), {})
        findings = [
            f["canonical_id"] + " · " + f["description"]
            for f in result.get("finding_history", []) if matches(f)
        ]
        approval = next(filter(matches, result.get("decisions", [])), {})
        steps.append({
            "attempt": event["attempt"],
            "iteration": event["iteration"],
            "session": event.get("session_id") or "",
            "turns": event["turns"],
            "duration": event["duration_ms"],
            "parsed": event["closeout_parse_ok"],
            "gate": record.get("gate_ok"),
            "summary": record.get("closeout", {}).get("summary", "")[:1500],
            "version": record.get("spec_version"),
            "revision": record.get("task_revision"),
            "findings": findings,
            "decision": approval.get("decision", ""),
            "question": approval.get("question_id", ""),
            "addition": approval.get("addition", ""),
        })
    pending = result.get("mcp_pending")
    if steps and pending:
        steps[-1].update(
            decision="reject" if result.get("reason") == "scope_rejected" else "pending",
            question=pending["question_id"],
            addition=result["proposal"]["draft"]["spec_addition"],
        )
    return steps


async def execute(request, engine, *, configure=None):
    host = ScopeHost(
        engine,
        UUID(request["project_id"]),
        UUID(request["change_id"]),
        worktree=request["worktree"],
        requirement_id=request["requirement_id"],
        branch=request["branch"],
    )
    initial = prepare(host, request)
    root = Path(initial["repo_dir"])
    if type(request["attempt"]) is not int or request["attempt"] < 0:
        raise ValueError("Invalid attempt")
    checkpoint = (
        Path(request["data_dir"])
        / "refinement"
        / str(host.change)
        / f"{initial['task_id']}-{request['attempt']}.sqlite"
    )
    client = LazyClient(root)
    opts = options(root, initial["outputs"], client)
    if configure:
        configure(opts)
    try:
        result = await run_durable(
            checkpoint,
            host,
            {"configurable": opts},
            None if checkpoint.exists() else initial,
        )
    except RegistrationUnavailable:
        return {"status": "retry", "reason": "registration_unavailable", "session_ids": []}
    finally:
        if client.client:
            await client.client.stop()
    reason = result.get("reason", "incomplete")
    passed = (
        reason == "review_passed"
        and result.get("gate_ok")
        and not result.get("needs_human")
    )
    response = {
        "status": "passed"
        if passed
        else "waiting"
        if reason == "mcp_approval_required"
        else "blocked",
        "reason": reason,
        "timeline": timeline(result),
        "session_ids": list(
            dict.fromkeys(
                t["session_id"]
                for t in result.get("telemetry", [])
                if t.get("session_id")
            )
        ),
    }
    if response["status"] == "waiting":
        response["question_id"] = result["mcp_pending"]["question_id"]
    if passed:
        if (
            result.get("findings")
            or result.get("mcp_pending")
            or not result.get("history")
            or not response["session_ids"]
        ):
            raise ValueError("Incomplete review")
        host.recover(result)
        sys.path.insert(
            0, str(Path(__file__).resolve().parents[3] / "mcp_sdd/host")
        )
        from v4_guard import review_digest

        with Session(engine) as session:
            task, _, _, event = host._baseline(session, result["task_id"])
            response["review_digest"] = review_digest(session, task, root, event)
        response.update(
            spec=result["spec"],
            task_text=result["task_text"],
            acceptance_checks=initial["acceptance_checks"],
        )
    return response


if __name__ == "__main__":
    from mcp_sdd.config import get_settings

    get_settings()
    engine = create_engine(os.environ.pop("MCP_SDD_HOST_DATABASE_URL"))
    # The private engine already owns the host connection. Never pass DB settings to the SDK.
    for name in list(os.environ):
        if (
            name.startswith("MCP_SDD_")
            or name.endswith("DATABASE_URL")
            or name in {"PGHOST", "PGPASSWORD", "PGPASSFILE", "PGSERVICE", "PYTHONPATH"}
        ):
            del os.environ[name]
    try:
        print(json.dumps(asyncio.run(execute(json.load(sys.stdin), engine))))
    finally:
        engine.dispose()
