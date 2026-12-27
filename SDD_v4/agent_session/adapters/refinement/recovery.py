"""One private host-owned SQLite checkpoint per experimental MCP run (Linux)."""

import asyncio
import fcntl
import json
from contextlib import contextmanager
from pathlib import Path

import aiosqlite
from budget import Budget, BudgetStop, current_budget
from factory import AgentCloseout, ExecutionScope, Finding
from langchain_core.runnables import RunnableConfig
from langgraph.checkpoint.serde.jsonplus import JsonPlusSerializer
from langgraph.checkpoint.sqlite.aio import AsyncSqliteSaver
from langgraph.types import Command
from mcp_sdd.workspace_snapshot import workspace_digest
from refinement import build_refinement_graph, escalate


@contextmanager
def exclusive(path):
    with path.open("a+b") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield


class RegistrationUnavailable(ConnectionError):
    """Registration may have committed. Resume from register_pending to reconcile."""


class Durable:
    def __init__(self, host, db, meter):
        self.host, self.db, self.meter = host, db, meter

    async def register(self, state, config):
        try:
            ref = self.host.register_or_find(state, state["proposal"])
        except ConnectionError as exc:
            raise RegistrationUnavailable() from exc
        return Command(
            goto="recover_scope",
            update={
                "mcp_pending": ref,
                "reason": "mcp_approval_required",
                "needs_human": True,
            },
        )

    async def recover(self, state, config):
        decision = self.host.recover(state, waiting=True)
        if decision.pop("decision") != "approve":
            return escalate("scope_rejected")
        decision["decisions"][-1].update(
            attempt=state["attempt"],
            iteration=state["iteration"],
            addition=state["proposal"]["draft"]["spec_addition"],
        )
        return Command(
            goto="agent",
            update={
                **decision,
                "iteration": state["iteration"] + 1,
                "amendment": state["proposal"]["draft"],
                "mcp_pending": None,
                "reason": "revalidating",
                "needs_human": False,
                "gate_ok": False,
                "last_gate_error": "",
            },
        )

    async def reserve(self, state):
        # A lost session cannot be reused. Charge its attempt before sending any prompt.
        async with self.db.execute(
            "SELECT attempt FROM attempts WHERE iteration=? AND base=?",
            (state["iteration"], state["attempt"]),
        ) as cursor:
            previous = await cursor.fetchone()
        attempt = previous[0] + 1 if previous else state["attempt"]
        if previous and self.meter.max_cost is not None:
            raise BudgetStop("cost_unavailable")
        if (
            not previous
            and state.get("workspace_digest")
            and state["workspace_digest"] != workspace_digest(state["repo_dir"])
        ):
            raise ValueError("Workspace changed before execution")
        if attempt > state["max_attempts"]:
            return None
        await self.db.execute(
            "INSERT OR REPLACE INTO attempts VALUES(?,?,?)",
            (state["iteration"], state["attempt"], attempt),
        )
        await self.db.commit()
        return attempt

    def wrap(self, name, fn):
        async def node(state, config: RunnableConfig):
            self.meter.check()
            if name == "agent":
                self.host.recover(state)
                attempt = await self.reserve(state)
                if attempt is None:
                    return escalate(
                        "interrupted_attempt_limit",
                        attempt=state["max_attempts"],
                        workspace_digest=workspace_digest(state["repo_dir"]),
                        checkpoint_usage=self.meter.snapshot(),
                    )
                if attempt != state["attempt"]:
                    state = {
                        **state,
                        "attempt": attempt,
                        "last_gate_error": "Sesión perdida. Inspecciona los cambios parciales antes de continuar.",
                    }
            result = await fn(state, config)
            update = result.update if isinstance(result, Command) else result
            if name == "agent":
                update["attempt"] = state["attempt"]
            update["checkpoint_usage"] = self.meter.snapshot()
            update["workspace_digest"] = workspace_digest(state["repo_dir"])
            return result

        return node


async def run_durable(path, host, config, state=None):
    """Supply initial state only on creation. Resume exclusively from the saved thread."""
    path = Path(path).resolve()
    opts = config["configurable"]
    if state is not None:
        if path.is_relative_to(Path(state["repo_dir"]).resolve()):
            raise ValueError("Checkpoints must be outside the workspace")
        state = {
            "attempt": 1,
            "max_attempts": 1,
            "max_iterations": 3,
            **state,
            "iteration": 1,
        }
        if (
            not 1 <= state["attempt"] <= state["max_attempts"]
            or state["max_iterations"] < 1
        ):
            raise ValueError("Invalid execution budget")
        host.recover(state)
        state["workspace_digest"] = workspace_digest(state["repo_dir"])
    elif not path.is_file():
        raise FileNotFoundError(path)
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    path.touch(mode=0o600, exist_ok=True)
    with exclusive(path):
        async with aiosqlite.connect(path) as db:
            return await _run(db, host, opts, state)


async def _run(db, host, opts, state):
    meter = Budget(opts)
    scope = ExecutionScope()
    durable = Durable(host, db, meter)
    saver = AsyncSqliteSaver(
        db, serde=JsonPlusSerializer(allowed_msgpack_modules=[AgentCloseout, Finding])
    )
    graph = build_refinement_graph(saver, durable)
    settings = {
        "configurable": {
            **{
                k: opts[k]
                for k in (
                    "copilot_client",
                    "session_options",
                    "timeout_s",
                    "gate_command",
                    "gate_timeout_s",
                    "review",
                    "refine",
                    "propose_scope",
                )
                if k in opts
            },
            "thread_id": "refinement",
            "durable": True,
            "execution_scope": scope,
            "mcp_register": host.register,
        }
    }
    binding = json.dumps(
        [
            str(host.project),
            str(host.change),
            opts["gate_command"],
            meter.timeout,
            meter.max_cost,
            meter.max_context,
            host.worktree,
            host.branch,
            host.requirement_id,
        ]
    )
    await db.execute("CREATE TABLE IF NOT EXISTS control(binding TEXT, stop TEXT)")
    await db.execute(
        "CREATE TABLE IF NOT EXISTS attempts(iteration INTEGER, base INTEGER, attempt INTEGER, PRIMARY KEY(iteration,base))"
    )
    async with db.execute("SELECT binding,stop FROM control") as cursor:
        row = await cursor.fetchone()
    if state is not None:
        if row:
            raise ValueError("Run already exists")
        await db.execute("INSERT INTO control VALUES(?,NULL)", (binding,))
        await db.commit()
        initial = state
    else:
        if not row or row[0] != binding:
            raise ValueError("Missing or incompatible checkpoint")
        saved = await graph.aget_state(settings)
        initial = saved.values
        if not initial:
            raise ValueError("Incomplete checkpoint")
        if row[1]:
            return {**initial, "reason": row[1], "needs_human": True}
        if saved.next != ("register_pending",):
            waiting = saved.next == ("recover_scope",)
            current = host.recover(initial, waiting=waiting)
            if waiting and current["decision"] == "pending":
                return initial
        if saved.next != ("agent",) and initial.get(
            "workspace_digest"
        ) != workspace_digest(initial["repo_dir"]):
            raise ValueError("Workspace changed since checkpoint")
        if not saved.next:
            return initial
        usage = initial.get("checkpoint_usage", {})
        meter.started -= usage.get("duration_ms", 0) / 1000
        meter.usage = usage.get("roles", {})
        meter.cost = usage.get("sdk_cost") or 0
        meter.peak = usage.get("context_peak") or 0
    settings["recursion_limit"] = (
        8 * initial["max_attempts"] * initial["max_iterations"] + 6
    )
    token = current_budget.set(meter)
    try:
        meter.check()
        async with asyncio.timeout(
            meter.timeout - meter.snapshot()["duration_ms"] / 1000
        ):
            await graph.ainvoke(state, settings, durability="sync")
    except (TimeoutError, BudgetStop) as exc:
        reason = str(exc) if isinstance(exc, BudgetStop) else "time_limit"
        await db.execute("UPDATE control SET stop=?", (reason,))
        await db.commit()
        return {
            **(await graph.aget_state(settings)).values,
            "needs_human": True,
            "reason": reason,
        }
    finally:
        current_budget.reset(token)
        await scope.close()
    return (await graph.aget_state(settings)).values
