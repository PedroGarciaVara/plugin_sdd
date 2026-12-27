"""Experimental, bounded review loop. No direct writes to MCP-SDD."""

import asyncio
import operator
import sqlite3
from copy import deepcopy
from typing import Annotated, Literal

from budget import Budget, BudgetStop, current_budget
from factory import ExecutionScope, FactoryState, Finding, agent_node, static_gate
from langchain_core.runnables import RunnableConfig
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command
from progress import consolidate, stalled
from proposal import ScopeDraft, make_proposal
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError


class Amendment(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, str_strip_whitespace=True)
    finding_ids: list[str] = Field(min_length=1, max_length=30)
    objective: str = Field(min_length=1, max_length=2000)
    acceptance_criteria: list[Annotated[str, Field(min_length=1, max_length=1000)]] = (
        Field(min_length=1, max_length=20)
    )


class ReviewState(FactoryState, total=False):
    task_text: str
    task_revision: int
    spec_version: int
    checkpoint_usage: dict
    workspace_digest: str
    mcp_pending: dict | None
    proposal: dict
    decisions: Annotated[list[dict], operator.add]
    findings: list[dict]
    backlog: list[dict]
    finding_history: Annotated[list[dict], operator.add]
    history: Annotated[list[dict], operator.add]
    reason: str


def escalate(reason, **update):
    return Command(goto="human_triage", update={**update, "reason": reason})


async def gate(
    state: ReviewState, config: RunnableConfig
) -> Command[Literal["review", "bump_retry", "human_triage"]]:
    checked = await static_gate(state, config)
    event = state["telemetry"][-1]
    update = dict(
        checked.update,
        history=[
            {
                "attempt": state["attempt"],
                "iteration": state["iteration"],
                "spec_version": state.get("spec_version"),
                "task_revision": state.get("task_revision"),
                "closeout": state["closeout"].model_dump(),
                "evidence": state["evidence"],
                "gate_ok": checked.update["gate_ok"],
                "amendment": state.get("amendment"),
            }
        ],
    )
    if not update["gate_ok"]:
        if checked.goto == "bump_retry":
            return Command(goto="bump_retry", update=update)
        return escalate("gate_failed", **update)
    if event["parse_error"]:
        return escalate("invalid_report", **update)
    return Command(goto="review", update=update)


async def retry(state: ReviewState, config: RunnableConfig):
    await config["configurable"]["execution_scope"].close()
    return {"attempt": state["attempt"] + 1, "iteration": 1}


async def review(
    state: ReviewState, config: RunnableConfig
) -> Command[Literal["refine", "propose_scope", "human_triage", "__end__"]]:
    opts = config["configurable"]
    try:
        raw = await opts["review"](deepcopy(state))
    except (RuntimeError, OSError, TimeoutError, ValidationError):
        return escalate("review_unavailable")
    try:
        verified = TypeAdapter(list[Finding]).validate_python(raw, strict=True)
    except ValidationError:
        return escalate("invalid_review")
    ids = {f.id for f in verified}
    if len(verified) > 30 or len(ids) != len(verified):
        return escalate("invalid_review")
    findings = [f.model_dump() for f in verified]
    declared = {f.id: f.category for f in state["closeout"].pending_points}
    if not declared.keys() <= ids or any(
        f.id in declared and declared[f.id] != f.category for f in verified
    ):
        return escalate("unreviewed_points", findings=findings)
    try:
        findings, observations = consolidate(
            state.get("finding_history", []),
            verified,
            state["attempt"],
            state["iteration"],
        )
    except ValueError:
        return escalate("ambiguous_evidence", findings=findings)
    backlog = {f["id"]: f for f in state.get("backlog", [])}
    active = []
    for item in findings:
        if item["category"] in {"optimization", "out_of_scope"}:
            backlog[item["id"]] = item
        else:
            backlog.pop(item["id"], None)
            active.append(item)
    update = {
        "finding_history": observations,
        "findings": active,
        "backlog": list(backlog.values()),
    }
    scope_change = active and all(
        f["category"] == "missing_requirement" for f in active
    )
    if not scope_change and any(
        f["category"] not in {"bug", "missing_test"} for f in active
    ):
        return escalate("scope_review_required", **update)
    if not active:
        return Command(goto=END, update={**update, "reason": "review_passed"})
    if state["iteration"] >= state["max_iterations"]:
        return escalate("iteration_limit", **update)
    if stalled(state.get("findings", []), active):
        return escalate("no_progress", **update)
    return Command(goto="propose_scope" if scope_change else "refine", update=update)


async def propose_scope(
    state: ReviewState, config: RunnableConfig
) -> Command[Literal["approve_scope", "human_triage"]]:
    opts = config["configurable"]
    if not opts.get("propose_scope") or not (
        opts.get("decision_store") or opts.get("mcp_register")
    ):
        return escalate("scope_review_required")
    try:
        draft = ScopeDraft.model_validate(await opts["propose_scope"](deepcopy(state)))
        proposal = make_proposal(state, draft)
        if opts.get("durable"):
            return Command(goto="register_pending", update={"proposal": proposal})
        if "mcp_register" in opts:
            try:
                pending = opts["mcp_register"](deepcopy(state), deepcopy(proposal))
            except (RuntimeError, ValueError, TypeError, KeyError, OSError):
                return escalate("mcp_registration_failed", proposal=proposal)
            return escalate(
                "mcp_approval_required", proposal=proposal, mcp_pending=pending
            )
        opts["decision_store"].register(state["repo_dir"], proposal)
    except (RuntimeError, ValueError, TypeError, KeyError, OSError, sqlite3.Error):
        return escalate("invalid_scope_proposal")
    return Command(goto="approve_scope", update={"proposal": proposal})


async def approve_scope(
    state: ReviewState, config: RunnableConfig
) -> Command[Literal["agent", "human_triage"]]:
    opts = config["configurable"]
    proposal = state["proposal"]
    try:
        store = opts["decision_store"]
        record = store.read(proposal["proposal_id"])
        if record["decision"] is None and opts.get("on_proposal"):
            # Only a persisted decision counts. Ignore any callback return value.
            await opts["on_proposal"](deepcopy(proposal))
            record = store.read(proposal["proposal_id"])
        draft = ScopeDraft.model_validate(proposal["draft"])
        if record["body"] != make_proposal(state, draft):
            return escalate("stale_scope_proposal")
    except (RuntimeError, ValueError, TypeError, KeyError, OSError, sqlite3.Error):
        return escalate("decision_unavailable")
    if record["decision"] is None:
        return escalate("approval_required")
    audit = {k: record[k] for k in ("id", "decision", "actor", "decided_at")}
    if record["decision"] != "approve":
        return escalate("scope_rejected", decisions=[audit])
    return Command(
        goto="agent",
        update={
            "spec": proposal["spec"],
            "task_text": proposal["task_text"],
            "spec_version": proposal["spec_version"],
            "task_revision": proposal["task_revision"],
            "decisions": [audit],
            "iteration": state["iteration"] + 1,
            "amendment": proposal["draft"],
        },
    )


async def refine(
    state: ReviewState, config: RunnableConfig
) -> Command[Literal["agent", "human_triage"]]:
    try:
        raw = await config["configurable"]["refine"](deepcopy(state))
    except (RuntimeError, OSError, TimeoutError, ValidationError):
        return escalate("refinement_unavailable")
    try:
        amendment = Amendment.model_validate(raw)
    except ValidationError:
        return escalate("invalid_amendment")
    if sorted(amendment.finding_ids) != sorted(f["id"] for f in state["findings"]):
        return escalate("unmatched_amendment")
    return Command(
        goto="agent",
        update={
            "iteration": state["iteration"] + 1,
            "amendment": amendment.model_dump(),
        },
    )


def build_refinement_graph(checkpointer=None, durable=None):
    graph = StateGraph(ReviewState)
    nodes = {
        "agent": agent_node,
        "static_gate": gate,
        "review": review,
        "refine": refine,
        "propose_scope": propose_scope,
        "approve_scope": approve_scope,
        "bump_retry": retry,
    }
    if durable:
        nodes.update(register_pending=durable.register, recover_scope=durable.recover)
    for name, fn in nodes.items():
        graph.add_node(name, durable.wrap(name, fn) if durable else fn)
    graph.add_node("human_triage", lambda state: {"needs_human": True})
    graph.add_edge(START, "agent")
    graph.add_edge("bump_retry", "agent")
    graph.add_edge("human_triage", END)
    return graph.compile(
        checkpointer=checkpointer,
        interrupt_before=["recover_scope"] if durable else None,
    )


async def run_refinement(state, config):
    scope = ExecutionScope()
    initial = {
        "max_iterations": 3,
        "attempt": 1,
        "max_attempts": 1,
        **state,
        "iteration": 1,
    }
    if not (
        1 <= initial["attempt"] <= initial["max_attempts"]
        and initial["max_iterations"] >= 1
    ):
        raise ValueError("Invalid execution budget")
    opts = {**config["configurable"], "execution_scope": scope}
    limit = 6 * initial["max_attempts"] * initial["max_iterations"] + 5
    meter = Budget(opts)
    token = current_budget.set(meter)
    latest = initial
    try:
        async with asyncio.timeout(meter.timeout):
            async for snapshot in build_refinement_graph().astream(
                initial,
                {**config, "configurable": opts, "recursion_limit": limit},
                stream_mode="values",
            ):
                latest = snapshot
                meter.check()
    except (TimeoutError, BudgetStop) as exc:
        latest = {
            **latest,
            "reason": str(exc) if isinstance(exc, BudgetStop) else "time_limit",
            "needs_human": True,
        }
    finally:
        current_budget.reset(token)
        await scope.close()
    return {**latest, "usage": meter.snapshot()}
