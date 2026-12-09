"""Seed two ready dependent tasks for realSchedulerSmoke.cjs in a disposable DB.

Reuses the backend's integration fixture; run in the backend virtualenv with
MCP_SDD_TEST_DATABASE_URL explicitly set. No production approvals are synthesized.
"""
import json
import runpy
import tempfile
from pathlib import Path

from sqlalchemy.orm import Session

from mcp_sdd.db.models import Project, Task

backend = Path(__file__).resolve().parents[2].parent / "mcp_sdd"
module = runpy.run_path(str(backend / "tests/test_execution.py"))
root = Path(tempfile.mkdtemp(prefix="sdd-live-workspace-"))
generator = module["fixture"].__wrapped__(root)
engine, project_id, change_id, task_ids, workspace = next(generator)
with Session(engine) as session, session.begin():
    first, second = [session.get(Task, key) for key in task_ids]
    first.objective = "Create arithmetic.py containing def add(a, b) returning a + b. Do not run commands or change task status."
    first.acceptance_checks = ["Host probe imports arithmetic.add and asserts add(2, 3) == 5"]
    second.objective = "Add README.md explaining arithmetic.add and example add(2,3)==5. Keep arithmetic.py working. Do not run commands or change task status."
    second.acceptance_checks = ["Host probe passes and README.md documents arithmetic.add"]
    project = session.get(Project, project_id)
    print(json.dumps({"project_id": str(project_id), "project_name": project.name,
                      "change_id": str(change_id), "task_ids": [str(t) for t in task_ids],
                      "workspace": workspace}))
