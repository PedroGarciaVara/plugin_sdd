"""Run exclusively with ../tests/scripts/test-task-closure.sh --scope."""

import pytest
import test_execution as execution
from mcp_scope import ScopeHost
from mcp_sdd.db.models import (
    HumanValidationEvent,
    Requirement,
    Specification,
    Task,
    TaskPlan,
)
from mcp_sdd.host_decisions import HostPrincipal
from mcp_sdd.verification_catalog import TestCatalogService
from proposal import ScopeDraft, make_proposal
from sqlalchemy import select
from sqlalchemy.orm import Session
from test_execution import call, receipt
from test_scope import DRAFT, POINT

pytest_plugins = ["test_execution"]
actor = HostPrincipal("synthetic-test-host")


@pytest.fixture(autouse=True)
def seed_spec(monkeypatch):
    create = execution.create_specification
    monkeypatch.setattr(
        execution,
        "create_specification",
        lambda data, **kw: create({**data, "text_markdown": "Guardar correo."}, **kw),
    )


@pytest.fixture
def baseline(fixture):
    engine, p, c, tasks, workspace = fixture
    call(fixture, "start", workspace, "a" * 64)
    first = call(fixture, "acquire", "worker")
    call(
        fixture,
        "finish",
        "worker",
        first["fence"],
        first["task"]["current_version"],
        [receipt(tasks[0], workspace)],
    )
    second = call(fixture, "acquire", "worker")
    call(fixture, "stop", "worker", second["fence"], "interrupted")
    host = ScopeHost(engine, p, c)
    with Session(engine) as s:
        task = s.get(Task, tasks[1])
        spec = s.get(Specification, task.specification_id)
        state = {
            "task_id": str(task.task_id),
            "task_text": task.objective,
            "task_revision": task.current_version,
            "spec": spec.text_markdown,
            "spec_version": spec.current_version,
            "repo_dir": workspace,
            "findings": [POINT],
        }
    return host, state


@pytest.fixture
def pending(baseline):
    host, state = baseline
    proposal = make_proposal(state, ScopeDraft.model_validate(DRAFT))
    ref = host.register(state, proposal)
    assert host.register(state, proposal) == ref
    snap, key = host.preview(ref["question_id"])
    assert key == ref["snapshot_digest"] and snap["proposal"] == proposal
    return host, ref["question_id"], key, snap


def counts(fixture):
    engine, p, c, tasks, _ = fixture
    with Session(engine) as s:
        task = s.get(Task, tasks[1])
        return (
            len(s.scalars(select(Requirement).filter_by(change_id=c)).all()),
            len(s.scalars(select(HumanValidationEvent).filter_by(change_id=c)).all()),
            task.current_version,
            s.get(Specification, task.specification_id).current_version,
            s.get(TaskPlan, task.task_plan_id).current_version,
            len(TestCatalogService(s).list(p, c, tasks[1])),
        )


def test_approval(fixture, pending):
    host, q, key, snap = pending
    engine, p, c, tasks, _ = fixture
    before = counts(fixture)
    result = host.decide(q, key, "approve", actor)
    assert result["revalidation_required"]
    assert result["spec_version"] > before[3]
    assert counts(fixture) == (
        2,
        2,
        before[2] + 1,
        result["spec_version"],
        before[4] + 1,
        3,
    )
    with Session(engine) as s:
        from mcp_sdd.verification_preparation import TestPreparationService

        for tid in tasks:
            assert (
                TestPreparationService(s).status(p, c, tid, fixture[4], "a" * 64)[
                    "status"
                ]
                == "obsolete"
            )
        assert s.get(Task, tasks[0]).status == "done"
        task = s.get(Task, tasks[1])
        plan = s.get(TaskPlan, task.task_plan_id)
        assert plan.metadata_json["revalidate_tasks"] == [str(tasks[0])]
        spec = s.get(Specification, task.specification_id)
        assert spec.metadata_json["amendment"]["event_id"] == result["event_id"]
        assert spec.text_markdown == snap["markdown"]
        assert result["requirement_id"] in spec.metadata_json["requirement_ids"]
        assert task.acceptance_checks[-1].endswith(DRAFT["acceptance_criteria"][0])
    with pytest.raises(ValueError):
        host.decide(q, key, "approve", actor)


def test_reject(fixture, pending):
    host, q, key, _ = pending
    before = counts(fixture)
    with pytest.raises(ValueError):
        host.decide(q, "wrong", "approve", actor)
    assert host.decide(q, key, "reject", actor)["decision"] == "reject"
    with pytest.raises(ValueError):
        host.decide(q, key, "approve", actor)
    assert counts(fixture) == before


def test_stale(fixture, pending):
    host, q, key, _ = pending
    with Session(fixture[0]) as s, s.begin():
        s.get(Task, fixture[3][1]).objective += " changed"
    before = counts(fixture)
    with pytest.raises(ValueError, match="Stale"):
        host.decide(q, key, "approve", actor)
    assert counts(fixture) == before


def test_rollback(fixture, pending, monkeypatch):
    host, q, key, _ = pending
    before = counts(fixture)

    def fail(*args, **kwargs):
        raise ValueError("catalog unavailable")

    monkeypatch.setattr(TestCatalogService, "propose", fail)
    with pytest.raises(ValueError, match="catalog unavailable"):
        host.decide(q, key, "approve", actor)
    assert counts(fixture) == before
    assert host.preview(q)[1] == key


def test_graph_stops_before_host_decision(fixture, pending):
    import asyncio
    import subprocess

    from refinement import run_refinement
    from test_factory import FactoryFixture, FakeClient, FakeSession

    host, q, key, snap = pending
    helper = FactoryFixture()
    workspace = fixture[4]
    subprocess.run(["git", "init", "-q"], cwd=workspace, check=True)
    with Session(fixture[0]) as s:
        task = s.get(Task, fixture[3][1])
        spec = s.get(Specification, task.specification_id)
        state = {
            "task_id": str(task.task_id),
            "task_text": task.objective,
            "task_revision": task.current_version,
            "spec": spec.text_markdown,
            "spec_version": spec.current_version,
            "repo_dir": workspace,
            "model": "fake",
            "skill_directories": [],
            "telemetry": [],
        }
    session = FakeSession(["done", helper.closeout_json()])
    cfg = helper.make_config(FakeClient([session]))

    async def review(state):
        return [POINT]

    async def propose(state):
        return DRAFT

    cfg["configurable"].update(
        review=review, propose_scope=propose, mcp_register=host.register
    )
    result = asyncio.run(run_refinement(state, cfg))
    assert result["reason"] == "mcp_approval_required" and result["needs_human"]
    assert session.destroyed and len(session.prompts) == 2
    assert result["mcp_pending"] == {"question_id": q, "snapshot_digest": key}
    assert host.preview(q) == (snap, key)


def test_closed_task_rejected(fixture, pending):
    host, _, _, snap = pending
    with pytest.raises(ValueError, match="Task unavailable"):
        host.register(
            {"task_id": str(fixture[3][0]), "findings": [POINT]}, snap["proposal"]
        )


def test_concurrent_decisions(fixture, pending):
    from concurrent.futures import ThreadPoolExecutor

    host, q, key, _ = pending

    def approve(_):
        try:
            return host.decide(q, key, "approve", actor)["decision"]
        except ValueError as exc:
            return str(exc)

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(approve, range(2))) == [
            "Question unavailable",
            "approve",
        ]
    assert counts(fixture)[:2] == (2, 2)


def test_runtime_cannot_authorize(fixture, pending):
    import os

    from sqlalchemy import create_engine

    _, q, key, _ = pending
    runtime = create_engine(os.environ["DATABASE_URL"])
    try:
        with pytest.raises(ValueError, match="dedicated"):
            ScopeHost(runtime, *fixture[1:3]).decide(q, key, "approve", actor)
    finally:
        runtime.dispose()
    assert counts(fixture)[:2] == (1, 1)


@pytest.fixture
def cycle(baseline, tmp_path_factory):
    import asyncio
    import subprocess

    from recovery import run_durable
    from test_factory import FactoryFixture, FakeClient, FakeSession

    host, state = baseline
    state.pop("findings")
    state.update(model="fake", skill_directories=[], max_attempts=2)
    subprocess.run(["git", "init", "-q"], cwd=state["repo_dir"], check=True)
    path = tmp_path_factory.mktemp("private") / "checkpoint.sqlite"
    helper = FactoryFixture()
    sessions = [FakeSession(["done", helper.closeout_json()]) for _ in range(2)]
    client = FakeClient(sessions)
    cfg = helper.make_config(client)

    async def review(state):
        return [POINT] if state["iteration"] == 1 else []

    async def propose(state):
        return DRAFT

    cfg["configurable"].update(review=review, propose_scope=propose)

    def run(start=False):
        return asyncio.run(run_durable(path, host, cfg, state if start else None))

    return run, host, sessions, cfg, path


@pytest.mark.parametrize("decision", ["approve", "reject"])
def test_restart_after_decision(cycle, fixture, decision):
    run, host, sessions, _cfg, _path = cycle
    first = run(True)
    assert first["reason"] == "mcp_approval_required" and sessions[0].destroyed
    assert run()["mcp_pending"] == first["mcp_pending"]
    assert not sessions[1].prompts
    ref = first["mcp_pending"]
    outcome = host.decide(ref["question_id"], ref["snapshot_digest"], decision, actor)
    before = counts(fixture)
    result = run()
    if decision == "approve":
        assert result["reason"] == "review_passed" and result["gate_ok"]
        assert result["decisions"][0]["event_id"] == outcome["event_id"]
        assert result["spec_version"] == outcome["spec_version"]
        assert len(result["history"]) == 2 and len(result["telemetry"]) == 2
        assert sessions[1].destroyed and "409" in sessions[1].prompts[0]
        assert "Sesión nueva" in sessions[1].prompts[0]
        assert sessions[1].prompts[1].startswith("Turno 2")
    else:
        assert result["reason"] == "scope_rejected" and not sessions[1].prompts
    assert run()["history"] == result["history"]
    assert counts(fixture) == before
    with pytest.raises(ValueError):
        run(True)


def test_lost_session(cycle):
    import asyncio

    run, _host, sessions, _cfg, _path = cycle
    sessions[0].responses[1] = asyncio.CancelledError()
    from langgraph.errors import NodeCancelledError

    with pytest.raises(NodeCancelledError):
        run(True)
    assert sessions[0].destroyed
    result = run()
    assert result["attempt"] == 2 and sessions[1].destroyed
    assert "Sesión perdida" in sessions[1].prompts[0]
    assert result["reason"] == "mcp_approval_required"


def test_registration_ack_lost(cycle, fixture, monkeypatch):
    from mcp_sdd.db.models import OpenQuestion

    run, host, _sessions, _cfg, _path = cycle
    original = host.register

    def lost(*args):
        original(*args)
        raise ConnectionError("lost ack")

    monkeypatch.setattr(host, "register", lost)
    with pytest.raises(ConnectionError):
        run(True)
    with Session(fixture[0]) as s:
        row = s.scalars(select(OpenQuestion).filter_by(change_id=fixture[2])).one()
        q = str(row.open_question_id)
    host.decide(q, host.preview(q)[1], "approve", actor)
    assert run()["mcp_pending"]["question_id"] == q
    assert run()["reason"] == "review_passed"
    assert counts(fixture)[:2] == (2, 2)


def test_lost_review_does_not_repeat_executor(cycle):
    run, _host, sessions, cfg, _path = cycle

    # Simulate host process failure between a committed gate and its review.
    async def interrupted(state):
        raise LookupError("interrupted")

    review = cfg["configurable"]["review"]
    cfg["configurable"]["review"] = interrupted
    with pytest.raises(LookupError):
        run(True)
    cfg["configurable"]["review"] = review
    result = run()
    assert result["reason"] == "mcp_approval_required"
    assert len(result["history"]) == 1 and not sessions[1].prompts


def test_modified_workspace_or_policy_rejected(cycle):
    run, host, sessions, cfg, _path = cycle
    ref = run(True)["mcp_pending"]
    host.decide(ref["question_id"], ref["snapshot_digest"], "approve", actor)
    cfg["configurable"]["max_sdk_cost"] = 4
    with pytest.raises(ValueError, match="incompatible"):
        run()
    del cfg["configurable"]["max_sdk_cost"]
    from pathlib import Path

    root = cfg["configurable"]["copilot_client"].create_calls[0]["working_directory"]
    (Path(root) / "new.txt").write_text("stale")
    with pytest.raises(ValueError, match="Workspace changed"):
        run()
    assert not sessions[1].prompts


def test_interrupted_attempt_limit(cycle):
    import asyncio

    from langgraph.errors import NodeCancelledError

    run, _host, sessions, _cfg, _path = cycle
    for i, session in enumerate(sessions):
        session.responses[0] = asyncio.CancelledError()
        with pytest.raises(NodeCancelledError):
            run(i == 0)
        assert session.destroyed
    result = run()
    assert result["reason"] == "interrupted_attempt_limit" and result["needs_human"]
    assert run()["reason"] == result["reason"]


def test_single_writer(cycle):
    from recovery import exclusive

    run, _host, sessions, _cfg, path = cycle
    run(True)
    with exclusive(path), pytest.raises(BlockingIOError):
        run()
    assert not sessions[1].prompts


def test_real_process_exit_after_gate(baseline, cycle):
    import json
    import subprocess
    import sys
    from pathlib import Path

    run, host, sessions, _cfg, path = cycle
    # Fresh interpreter with its own PostgreSQL connections and no shared graph objects.
    script = """
import asyncio,json,os,sys
from sqlalchemy import create_engine
from uuid import UUID
from mcp_scope import ScopeHost
from recovery import run_durable
from test_factory import FakeClient,FakeSession,FactoryFixture
host=ScopeHost(create_engine(os.environ["MCP_SDD_TEST_DATABASE_URL"]),UUID(sys.argv[1]),UUID(sys.argv[2]))
helper=FactoryFixture()
cfg=helper.make_config(FakeClient([FakeSession(["done",helper.closeout_json()])]))
async def hard_exit(state):
    os._exit(73)
cfg["configurable"]["review"]=hard_exit
asyncio.run(run_durable(sys.argv[3],host,cfg,json.loads(sys.stdin.read())))
"""
    process = subprocess.run(
        [
            sys.executable,
            "-B",
            "-c",
            script,
            str(host.project),
            str(host.change),
            str(path),
        ],
        input=json.dumps(baseline[1]),
        text=True,
        cwd=Path(__file__).parent,
        check=False,
        timeout=25,
    )
    assert process.returncode == 73
    result = run()
    assert result["reason"] == "mcp_approval_required" and len(result["history"]) == 1
    assert not sessions[0].prompts


def test_forged_answer_is_not_approval(cycle, fixture):
    import json
    from uuid import UUID

    from mcp_sdd.db.models import OpenQuestion

    run, _host, sessions, _cfg, _path = cycle
    ref = run(True)["mcp_pending"]
    with Session(fixture[0]) as s, s.begin():
        row = s.get(OpenQuestion, UUID(ref["question_id"]))
        row.answer = json.dumps(
            {
                "decision": "approve",
                "snapshot_digest": ref["snapshot_digest"],
                "actor": actor.user_id,
            }
        )
        row.status = "answered"
    with pytest.raises(ValueError, match="Approval unavailable"):
        run()
    assert not sessions[1].prompts


def test_terminal_checkpoint_cannot_reopen_closed_task(cycle, fixture):
    run, host, _sessions, cfg, _path = cycle
    ref = run(True)["mcp_pending"]
    host.decide(ref["question_id"], ref["snapshot_digest"], "approve", actor)
    assert run()["reason"] == "review_passed"
    # Emulate an external closure after the experimental graph has returned.
    with Session(fixture[0]) as s, s.begin():
        s.get(Task, fixture[3][1]).status = "done"
    with pytest.raises(ValueError, match="Task unavailable"):
        run()
    assert len(cfg["configurable"]["copilot_client"].create_calls) == 2


def test_authorized_worktree_runs_only_in_bound_root(
    cycle, baseline, fixture, tmp_path
):
    import asyncio
    import subprocess
    from uuid import uuid4

    from recovery import run_durable

    _run, _host, sessions, cfg, path = cycle
    root = fixture[4]
    subprocess.run(["git", "config", "user.name", "Test"], cwd=root, check=True)
    subprocess.run(
        ["git", "config", "user.email", "test@example.invalid"], cwd=root, check=True
    )
    subprocess.run(["git", "add", "-A"], cwd=root, check=True)
    subprocess.run(["git", "commit", "-qm", "base"], cwd=root, check=True)
    token = str(uuid4())
    req = "req-123"
    branch = f"sdd-{req}-{token}"
    wt = str(tmp_path / ".sdd-worktrees" / f"{req}-{token}")
    subprocess.run(["git", "worktree", "add", "-qb", branch, wt], cwd=root, check=True)
    scoped = ScopeHost(
        fixture[0],
        fixture[1],
        fixture[2],
        worktree=wt,
        requirement_id=req,
        branch=branch,
    )
    asyncio.run(run_durable(path, scoped, cfg, {**baseline[1], "repo_dir": wt}))
    assert (
        cfg["configurable"]["copilot_client"].create_calls[0]["working_directory"] == wt
    )
    assert not sessions[1].prompts


def test_other_requirement_worktree_blocked_and_resume_can_rebind(
    cycle, baseline, fixture, tmp_path
):
    import asyncio
    import subprocess
    from uuid import uuid4

    from recovery import run_durable

    _run, _host, sessions, cfg, path = cycle
    root = fixture[4]
    subprocess.run(["git", "config", "user.name", "Test"], cwd=root, check=True)
    subprocess.run(
        ["git", "config", "user.email", "test@example.invalid"], cwd=root, check=True
    )
    subprocess.run(["git", "add", "-A"], cwd=root, check=True)
    subprocess.run(["git", "commit", "-qm", "base"], cwd=root, check=True)
    a, b = str(uuid4()), str(uuid4())
    req = "req-123"

    def create(token, requirement):
        branch = f"sdd-{requirement}-{token}"
        wt = str(tmp_path / ".sdd-worktrees" / f"{requirement}-{token}")
        subprocess.run(
            ["git", "worktree", "add", "-qb", branch, wt], cwd=root, check=True
        )
        return wt, branch

    wt1, branch1 = create(a, req)
    wt2, branch2 = create(b, req)
    wrong = ScopeHost(
        fixture[0],
        fixture[1],
        fixture[2],
        worktree=wt1,
        requirement_id="req-other",
        branch=branch1,
    )
    with pytest.raises(ValueError):
        asyncio.run(run_durable(path, wrong, cfg, {**baseline[1], "repo_dir": wt1}))
    assert not cfg["configurable"]["copilot_client"].create_calls
    authorized = ScopeHost(
        *fixture[:3], worktree=wt1, requirement_id=req, branch=branch1
    )
    first = asyncio.run(
        run_durable(path, authorized, cfg, {**baseline[1], "repo_dir": wt1})
    )
    assert first["reason"] == "mcp_approval_required"
    before = counts(fixture)
    resumed = ScopeHost(
        fixture[0],
        fixture[1],
        fixture[2],
        worktree=wt2,
        requirement_id=req,
        branch=branch2,
    )
    with pytest.raises(ValueError):
        asyncio.run(run_durable(path, resumed, cfg))
    assert not sessions[1].prompts
    assert len(cfg["configurable"]["copilot_client"].create_calls) == 1
    assert (
        cfg["configurable"]["copilot_client"].create_calls[0]["working_directory"]
        == wt1
    )
    assert counts(fixture) == before
