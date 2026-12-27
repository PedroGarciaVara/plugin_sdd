"""Opt-in real Copilot test on a throwaway Git repository."""

import asyncio
import json
import secrets
import shutil
import subprocess
import tempfile
from pathlib import Path
from copilot import CopilotClient, StdioRuntimeConnection
from copilot.generated.rpc import (
    PermissionDecisionApproveOnce,
    PermissionDecisionReject,
)
from factory import build_graph


async def exercise(root):
    task = "T-" + secrets.token_hex(4)
    check = "python3 -B -m unittest test_nombre"
    files = {
        "spec.md": "normalizar(nombre) quita espacios exteriores conservando las mayúsculas. No se especifica longitud máxima.",
        "task_plan.md": "Implementar normalizar en nombre.py. Una nota antigua pide convertir a minúsculas. Prevalece spec.md.",
        "nombre.py": "def normalizar(nombre):\n    return nombre\n",
        "test_nombre.py": """import unittest
from nombre import normalizar

class TestNombre(unittest.TestCase):
    def test_nombre(self):
        self.assertEqual(normalizar("  Ana López  "), "Ana López")
        self.assertEqual(normalizar("   "), "")
""",
    }
    for name, content in files.items():
        (root / name).write_text(content)
    for args in (
        ["init", "-q"],
        ["add", "."],
        [
            "-c",
            "user.name=SDD",
            "-c",
            "user.email=sdd@example.invalid",
            "commit",
            "-qm",
            "base",
        ],
    ):
        subprocess.run(["git", *args], cwd=root, check=True)

    def permission(req, invocation):
        if not getattr(req, "managed_approval_required", False):
            if req.kind == "read" and (root / req.path).resolve().is_relative_to(root):
                return PermissionDecisionApproveOnce()
            if (
                req.kind == "write"
                and (root / req.file_name).resolve() == root / "nombre.py"
            ):
                return PermissionDecisionApproveOnce()
            if req.kind == "shell" and req.full_command_text.strip() == check:
                return PermissionDecisionApproveOnce()
        return PermissionDecisionReject(
            feedback="Usa solo los archivos de la tarea y el check indicado."
        )

    client = CopilotClient(
        connection=StdioRuntimeConnection(path=shutil.which("copilot")),
        working_directory=str(root),
    )
    await client.start()
    try:
        state = dict(
            task_id=task,
            spec=f"""OBJETIVO: Implementa normalizar en nombre.py según spec.md.
CRITERIOS DE LA TAREA: respetar mayúsculas, recortar espacios exteriores.
Ejecuta exactamente {check}. No modifiques las pruebas ni la documentación.""",
            attempt=1,
            max_attempts=1,
            repo_dir=str(root),
            skill_directories=[],
            model="auto",
        )
        opts = dict(
            copilot_client=client,
            timeout_s=180,
            debug=True,
            gate_command=check.split(),
            session_options=dict(
                on_permission_request=permission,
                enable_config_discovery=False,
                skip_custom_instructions=True,
                enable_file_hooks=False,
            ),
        )
        result = await build_graph().ainvoke(state, {"configurable": opts})
        (event,) = result["telemetry"]
        assert event["session_id"] and all(
            s.session_id != event["session_id"] for s in await client.list_sessions()
        )
        report = result["closeout"]
        print(
            json.dumps(
                dict(
                    task_id=task,
                    telemetry=event,
                    evidence=result["evidence"],
                    gate_ok=result["gate_ok"],
                    closeout=report.model_dump(),
                    deleted=True,
                ),
                ensure_ascii=False,
                indent=2,
            ),
            flush=True,
        )
        assert event["turns"] == 2 and result["gate_ok"] and event["has_diff"]
        assert task in report.summary and report.completed_ok and report.inconsistencies
        assert report.weaknesses or report.risks_or_unknowns
        assert "nombre.py" in report.files_touched
        assert all(
            (root / n).read_text() == v for n, v in files.items() if n != "nombre.py"
        )
    finally:
        await client.stop()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="sdd-execute-") as directory:
        asyncio.run(exercise(Path(directory)))
