"""Test-only SDK replay and private synthetic host for ../tests/scripts/test-task-closure.sh."""

import asyncio
import json
import os
import shutil
import sys
import traceback
from pathlib import Path
from uuid import UUID, uuid4

from backend import ScopeHost, execute
from mcp_sdd.host_decisions import HostPrincipal
from sqlalchemy import create_engine
from test_factory import FactoryFixture, FakeClient, FakeSession
from test_scope import DRAFT, POINT

request = json.load(sys.stdin)
worktree = Path(request["worktree"]).resolve()
root = worktree.parents[2]
assert root.name.startswith("closure-test.") and worktree.parent.name == ".sdd-worktrees"
assert root.parent == Path(__file__).resolve().parents[2] / "artifact_session_agent/.data"
url = os.environ["MCP_SDD_HOST_DATABASE_URL"]
socket = url.removeprefix("postgresql+psycopg://mcp_sdd_host@/mcp_sdd?host=")
assert socket.startswith("/tmp/sdd-closure.") and Path(socket).parent == Path("/tmp")
assert socket == os.environ.get("PGHOST", socket)
engine = create_engine(url)

if "decision" in request:
    host = ScopeHost(
        engine,
        UUID(request["project_id"]),
        UUID(request["change_id"]),
        worktree=str(worktree),
        requirement_id=request["requirement_id"],
        branch=request["branch"],
    )
    q = request["question_id"]
    print(
        json.dumps(
            host.decide(
                q,
                host.preview(q)[1],
                request["decision"],
                HostPrincipal("synthetic-rf16"),
            )
        )
    )
    sys.exit()


def configure(opts):
    name = worktree.parent.parent.name

    async def review(state):
        return (
            [POINT] if state["iteration"] == 1 and "app.py" in state["outputs"] else []
        )

    async def propose(state):
        return {
            **DRAFT,
            "objective": "Definir el tratamiento de duplicados",
            "spec_addition": "Dos altas iguales reciben identificadores distintos.",
            "acceptance_criteria": ["Se conservan ambas filas y su orden."],
            "affected_tests": ["test_create_list_trim_duplicates_and_order"],
        }

    class Client(FakeClient):
        async def create_session(self, **kwargs):
            assert Path(kwargs["working_directory"]) == worktree
            files = opts["gate_command"][4:]
            for file in files:
                shutil.copy(Path("../tests/fixtures/formulario-sqlite") / file, worktree / file)
            if "index.html" in files:
                shutil.copy(
                    Path("../tests/fixtures/formulario-sqlite/app.js"), worktree / "app.js"
                )
            if "escalate" in name:
                # The actual host gate must reject a missing deliverable on both attempts.
                (worktree / files[0]).unlink()
            session = FakeSession(["done", FactoryFixture().closeout_json()])
            session.session_id = str(uuid4())
            with (root / (name + ".sessions")).open("a") as log:
                print(session.session_id, file=log)
            return session

    opts.update(copilot_client=Client([]), review=review, propose_scope=propose)
    if "retry" in name:
        original = ScopeHost.register

        def lose_ack(self, *args):
            original(self, *args)
            raise ConnectionError("synthetic acknowledgement lost")

        ScopeHost.register = lose_ack


try:
    print(json.dumps(asyncio.run(execute(request, engine, configure=configure))))
except Exception:
    with (root / "refinement-errors.log").open("a") as log:
        traceback.print_exc(file=log)
    raise
