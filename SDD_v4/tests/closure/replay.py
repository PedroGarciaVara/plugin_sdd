#!/usr/bin/env python3
from pathlib import Path

"""Replay only inside a dedicated closure test worktree."""
import sys, shutil, json

worktree = Path.cwd().resolve()
closure_root = next(
    (parent for parent in worktree.parents if parent.name.startswith("closure-test.")),
    None,
)
if closure_root is None or ".sdd-worktrees" not in worktree.parts:
    raise ValueError("Invalid fixture directory")
agent = sys.argv[sys.argv.index("--agent") + 1]
src = Path(__file__).resolve().parents[2] / "examples/formulario-sqlite"
if agent == "plan-task-agent":
    Path("task_plan.md").write_text(
        "1. Entregable ausente [missing.py]\n"
        if "fallo" in str(Path.cwd())
        else "1. API Python y base SQLite [app.py]\n2. Formulario de altas [index.html]\n"
    )
elif agent == "requirements-agent":
    shutil.copy(src / "spec.md", ".")
elif agent == "execute-agent":
    prompt = sys.argv[sys.argv.index("-p") + 1]
    files = (
        ("app.py", ".gitignore", "README.md")
        if "TAREA ASIGNADA: T-01" in prompt
        else ("app.js", "index.html")
    )
    if "fallo" in str(Path.cwd()):
        files += ("app.js", "index.html")
    for name in files:
        shutil.copy(src / name, ".")
elif agent == "test-agent":
    shutil.copytree(src / "tests", "tests", dirs_exist_ok=True)
    shutil.copy(src / "test-results.md", ".")
    if "fallo" in str(worktree):
        Path("tests/test_missing_deliverable.py").write_text(
            "from pathlib import Path\n\n"
            "import unittest\n\n"
            "class MissingDeliverableTest(unittest.TestCase):\n"
            "    def test_missing_planned_deliverable(self):\n"
            "        self.assertTrue(Path('missing.py').is_file())\n"
        )
elif agent == "documentation-agent":
    shutil.copy(src / "README.md", "README.md")
else:
    raise ValueError(agent)
print(json.dumps(dict(agent=agent, status="completed")))
