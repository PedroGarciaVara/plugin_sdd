"""Experimental host boundary. Never expose decide() or the host engine to Copilot."""

import hashlib
import json
from pathlib import Path
from uuid import UUID

from mcp_sdd.api.spec_tools import (
    answer_open_question,
    create_open_question,
    create_requirement,
    update_specification,
)
from mcp_sdd.db.models import (
    Change,
    ExecutionRun,
    OpenQuestion,
    Project,
    Requirement,
    Specification,
    Task,
    TaskPlan,
)
from mcp_sdd.db.repositories.spec import SqlAlchemySpecRepository
from mcp_sdd.domain.core import DomainError
from mcp_sdd.execution_access import verify_execution_access
from mcp_sdd.host_decisions import HostDecisionService, HostPrincipal
from mcp_sdd.planning import PlanningService, specification_digest
from proposal import ScopeDraft, make_proposal
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from worktree import validate_worktree


def encode(data):
    return json.dumps(data, sort_keys=True, ensure_ascii=False, separators=(",", ":"))


def digest(data):
    return hashlib.sha256(encode(data).encode()).hexdigest()


def write(session, tool, snapshot, **fields):
    response = tool(
        {
            "project_id": snapshot["project_id"],
            "change_id": snapshot["change_id"],
            "idempotency_key": digest(snapshot),
            **fields,
        },
        repository=SqlAlchemySpecRepository(session),
    )
    if not response.ok:
        raise ValueError(response.message)
    return response.artifacts[0]


class ScopeHost:
    def __init__(
        self,
        engine,
        project_id,
        change_id,
        worktree=None,
        requirement_id=None,
        branch=None,
    ):
        self.engine = engine
        self.worktree, self.requirement_id, self.branch = (
            worktree,
            requirement_id,
            branch,
        )
        self.project = project_id
        self.change = change_id

    def _workspace(self, session):
        root = Path(session.get(Project, self.project).local_path).resolve()
        if (
            self.worktree is None
            and self.requirement_id is None
            and self.branch is None
        ):
            return str(root)
        if None in (self.worktree, self.requirement_id, self.branch):
            raise ValueError("Incomplete worktree binding")
        return validate_worktree(root, self.requirement_id, self.branch, self.worktree)

    def _lock(self, session):
        verify_execution_access(session)
        change = session.get(Change, self.change, with_for_update=True)
        if (
            not change
            or change.project_id != self.project
            or change.status in {"completed", "archived"}
        ):
            raise ValueError("Change unavailable")

    def _snapshot(self, session, task_id, draft, findings):
        task, spec, plan, previous = self._baseline(session, task_id)
        p, c = self.project, self.change
        requirements = [
            {
                "id": str(r.requirement_id),
                "version": r.current_version,
                "title": r.title,
                "description": r.description,
            }
            for r in session.scalars(
                select(Requirement)
                .where(Requirement.project_id == p, Requirement.change_id == c)
                .order_by(Requirement.requirement_id)
                .with_for_update()
            )
        ]
        base = {
            "task_id": task_id,
            "task_revision": task.current_version,
            "task_text": task.objective,
            "spec": spec.text_markdown,
            "spec_version": spec.current_version,
            "findings": findings,
            "repo_dir": self._workspace(session),
        }
        proposal = make_proposal(base, draft)
        if any(f["category"] != "missing_requirement" for f in findings):
            raise ValueError("Unexpected scope category")
        criteria = {}
        for i, item in enumerate(draft.acceptance_criteria, 1):
            key = f"AC-{proposal['proposal_id'][:12]}-{i}"
            if len(item.splitlines()) != 1 or key in spec.text_markdown:
                raise ValueError("Ambiguous criterion")
            criteria[key] = item
        if any(line.startswith("AC-") for line in draft.spec_addition.splitlines()):
            raise ValueError("Use structured criteria")
        markdown = proposal["spec"] + "".join(f"\n{k} {v}" for k, v in criteria.items())
        amendment_id = "AMD-" + proposal["proposal_id"]
        return {
            "format": "sdd-v4-scope-v1",
            "task_objective": task.objective
            + " · "
            + amendment_id
            + ": "
            + ", ".join(criteria),
            "acceptance_checks": [
                *task.acceptance_checks,
                *(f"{k} {v}" for k, v in criteria.items()),
            ],
            "project_id": str(p),
            "change_id": str(c),
            "proposal": proposal,
            "findings": findings,
            "requirements": requirements,
            "prior_event": str(previous.human_validation_event_id),
            "specification_id": str(spec.specification_id),
            "prior_digest": specification_digest(spec),
            "plan_id": str(plan.task_plan_id),
            "plan_version": plan.current_version,
            "criteria": criteria,
            "markdown": markdown,
        }

    def register(self, state, proposal):
        """Only this operation is supplied to the graph by the host."""
        try:
            with Session(self.engine) as s, s.begin():
                self._lock(s)
                snap = self._snapshot(
                    s,
                    state["task_id"],
                    ScopeDraft.model_validate(proposal["draft"]),
                    state["findings"],
                )
                if proposal != snap["proposal"] or proposal != make_proposal(
                    state, ScopeDraft.model_validate(proposal["draft"])
                ):
                    raise ValueError("Stale proposal")
                # MCP blocks specification approval while any question is open.
                # Serialize proposals per change and allow an exact replay.
                existing = s.scalars(
                    select(OpenQuestion)
                    .filter_by(
                        project_id=self.project, change_id=self.change, status="open"
                    )
                    .with_for_update()
                )
                if any(question.question != encode(snap) for question in existing):
                    raise ValueError("Resolve the pending question first")
                ref = write(
                    s,
                    create_open_question,
                    snap,
                    question=encode(snap),
                    is_blocking=True,
                )
                if self._question(s, str(ref.artifact_id)).question != encode(snap):
                    raise ValueError("Question content changed")
                return {
                    "question_id": str(ref.artifact_id),
                    "snapshot_digest": digest(snap),
                }
        except (DomainError, SQLAlchemyError) as exc:
            raise RuntimeError("MCP registration failed") from exc

    def _question(self, s, question_id, *, open_only=True):
        self._lock(s)
        row = s.get(OpenQuestion, UUID(question_id), with_for_update=True)
        if (
            not row
            or (row.project_id, row.change_id) != (self.project, self.change)
            or (open_only and row.status != "open")
        ):
            raise ValueError("Question unavailable")
        content = json.loads(row.question)
        if (
            not isinstance(content, dict)
            or content.get("format") != "sdd-v4-scope-v1"
            or content.get("project_id") != str(self.project)
            or content.get("change_id") != str(self.change)
        ):
            raise ValueError("Unrelated question")
        return row

    def preview(self, question_id):
        with Session(self.engine) as s, s.begin():
            snap = json.loads(self._question(s, question_id).question)
            return snap, digest(snap)

    def decide(self, question_id, displayed_digest, decision, principal: HostPrincipal):
        """Private host call after displaying preview(). Identity comes from the authenticated host."""
        if not isinstance(principal, HostPrincipal) or decision not in (
            "approve",
            "reject",
        ):
            raise ValueError("Invalid host decision")
        with Session(self.engine) as s, s.begin():
            row = self._question(s, question_id)
            snap = json.loads(row.question)
            if digest(snap) != displayed_digest:
                raise ValueError("Wrong displayed snapshot")
            proposal = snap["proposal"]
            draft = ScopeDraft.model_validate(proposal["draft"])
            if decision == "approve" and snap != self._snapshot(
                s, proposal["task_id"], draft, snap["findings"]
            ):
                raise ValueError("Stale snapshot")
            answer = {
                "decision": decision,
                "actor": principal.user_id,
                "snapshot_digest": displayed_digest,
            }
            write(
                s,
                answer_open_question,
                snap,
                open_question_id=question_id,
                answer=encode(answer),
            )
            if decision == "reject":
                return answer
            amendment_id = "AMD-" + proposal["proposal_id"]
            req = write(
                s,
                create_requirement,
                snap,
                requirement_key=amendment_id,
                title=draft.objective,
                description=draft.spec_addition,
            )
            versions = {UUID(r["id"]): r["version"] for r in snap["requirements"]}
            versions[req.artifact_id] = req.current_version
            event = HostDecisionService(s, principal).approve_requirements(
                self.project,
                self.change,
                versions,
                note=f"{question_id} {displayed_digest}",
            )
            spec = s.get(Specification, UUID(snap["specification_id"]))
            metadata = dict(spec.metadata_json)
            metadata["amendment"] = {
                "amendment_id": amendment_id,
                "question_id": question_id,
                "event_id": str(event),
                "snapshot_digest": displayed_digest,
                "prior_digest": snap["prior_digest"],
            }
            write(
                s,
                update_specification,
                snap,
                specification_id=snap["specification_id"],
                expected_version=proposal["base_spec_version"],
                text_markdown=snap["markdown"],
                requirement_ids=[*metadata["requirement_ids"], str(req.artifact_id)],
                metadata_json=metadata,
                status="approved",
            )
            task_id = UUID(proposal["task_id"])
            PlanningService(s).revise_plan(
                self.project,
                self.change,
                spec.specification_id,
                expected_digest=specification_digest(spec),
                prior_digest=snap["prior_digest"],
                plan_version=snap["plan_version"],
                task_id=task_id,
                task_version=proposal["base_task_revision"],
                outputs=[],
                criteria={key: draft.affected_tests for key in snap["criteria"]},
            )
            task = s.get(Task, task_id)
            if (
                task.objective != snap["task_objective"]
                or task.acceptance_checks != snap["acceptance_checks"]
                or spec.text_markdown != snap["markdown"]
            ):
                raise ValueError("Applied scope differs from preview")
            return dict(
                **answer,
                event_id=str(event),
                requirement_id=str(req.artifact_id),
                spec_version=spec.current_version,
                task_revision=task.current_version,
                plan_version=s.get(TaskPlan, UUID(snap["plan_id"])).current_version,
                revalidation_required=True,
            )

    def _baseline(self, session, task_id):
        task = session.get(Task, UUID(task_id), with_for_update=True)
        p, c = self.project, self.change
        if (
            not task
            or (task.project_id, task.change_id) != (p, c)
            or task.status not in {"ready", "blocked", "test_failed"}
        ):
            raise ValueError("Task unavailable")
        spec = session.get(Specification, task.specification_id, with_for_update=True)
        plan = session.get(TaskPlan, task.task_plan_id, with_for_update=True)
        if (
            not spec
            or not plan
            or spec.status != "approved"
            or plan.status not in {"active", "approved"}
            or plan.specification_id != spec.specification_id
            or any((row.project_id, row.change_id) != (p, c) for row in (spec, plan))
            or plan.metadata_json.get("source_specification_digest")
            != specification_digest(spec)
        ):
            raise ValueError("Unverified baseline")
        previous = PlanningService(session)._require_current_requirement_approval(p, c)
        return task, spec, plan, previous

    def recover(self, state, *, waiting=False):
        """Read only. Neither a checkpoint nor an answered question grants approval."""
        with Session(self.engine) as s, s.begin():
            self._lock(s)
            task, spec, plan, event = self._baseline(s, state["task_id"])
            run = s.scalar(
                select(ExecutionRun).filter_by(change_id=self.change).with_for_update()
            )
            if run and (run.status != "blocked" or run.active_task_id):
                raise ValueError("Execution already active")
            workspace = Path(self._workspace(s)).resolve()
            if workspace != Path(state["repo_dir"]).resolve():
                raise ValueError("Workspace changed")
            current = {
                "spec": spec.text_markdown,
                "spec_version": spec.current_version,
                "task_text": task.objective,
                "task_revision": task.current_version,
            }
            if not waiting:
                if any(state[k] != v for k, v in current.items()):
                    raise ValueError("Stale checkpoint")
                if state.get("decisions"):
                    last = state["decisions"][-1]
                    if (
                        str(event.human_validation_event_id) != last["event_id"]
                        or event.note
                        != f"{last['question_id']} {last['snapshot_digest']}"
                    ):
                        raise ValueError("Superseded approval")
                return current
            ref = state["mcp_pending"]
            row = self._question(s, ref["question_id"], open_only=False)
            snap = json.loads(row.question)
            key = ref["snapshot_digest"]
            if (
                digest(snap) != key
                or snap["proposal"] != state["proposal"]
                or snap["proposal"]["task_id"] != state["task_id"]
                or snap["plan_id"] != str(plan.task_plan_id)
                or snap["specification_id"] != str(spec.specification_id)
            ):
                raise ValueError("Unrelated decision")
            if row.status == "open":
                if (
                    self._snapshot(
                        s,
                        state["task_id"],
                        ScopeDraft.model_validate(state["proposal"]["draft"]),
                        state["findings"],
                    )
                    != snap
                ):
                    raise ValueError("Stale pending proposal")
                return {"decision": "pending"}
            answer = json.loads(row.answer)
            if row.status != "answered" or answer["snapshot_digest"] != key:
                raise ValueError("Invalid answer")
            if answer["decision"] == "reject":
                return {"decision": "reject"}
            amendment = spec.metadata_json.get("amendment", {})
            if (
                answer["decision"] != "approve"
                or event.actor_logical != answer["actor"]
                or event.note != f"{row.open_question_id} {key}"
                or amendment.get("event_id") != str(event.human_validation_event_id)
                or amendment.get("question_id") != ref["question_id"]
                or amendment.get("snapshot_digest") != key
                or spec.text_markdown != snap["markdown"]
                or task.objective != snap["task_objective"]
                or task.acceptance_checks != snap["acceptance_checks"]
                or task.current_version != state["task_revision"] + 1
                or plan.current_version != snap["plan_version"] + 1
            ):
                raise ValueError("Approval unavailable or stale")
            return {
                **current,
                "acceptance_checks": task.acceptance_checks,
                "decision": "approve",
                "decisions": [
                    {
                        **answer,
                        "event_id": str(event.human_validation_event_id),
                        "question_id": ref["question_id"],
                    }
                ],
            }

    def register_or_find(self, state, proposal):
        """Recover a committed registration even when its acknowledgement was lost."""
        with Session(self.engine) as s, s.begin():
            self._lock(s)
            for row in s.scalars(
                select(OpenQuestion).filter_by(
                    project_id=self.project, change_id=self.change
                )
            ):
                try:
                    snap = json.loads(row.question)
                except ValueError:
                    continue
                if (
                    isinstance(snap, dict)
                    and snap.get("format") == "sdd-v4-scope-v1"
                    and snap.get("proposal") == proposal
                ):
                    return {
                        "question_id": str(row.open_question_id),
                        "snapshot_digest": digest(snap),
                    }
        return self.register(state, proposal)
