"""One real executor, with a reproducible host review of an omitted regression test."""

import asyncio
import argparse
from advisors import Advisors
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
from refinement import run_refinement
from factory import run


async def exercise(root, independent=False, model="auto"):
    task = "T-" + secrets.token_hex(4)
    check = "python3 -B -m unittest test_nombre"
    spec = "normalizar(nombre) elimina espacios exteriores y conserva mayúsculas y espacios interiores."
    files = {
        "spec.md": spec,
        "task_plan.md": "Implementar normalizar en nombre.py. El host asignará la cobertura adicional en otra iteración.",
        "nombre.py": "def normalizar(nombre):\n    return nombre\n",
        "test_nombre.py": """import unittest
from nombre import normalizar

class TestNombre(unittest.TestCase):
    def test_exteriores(self):
        self.assertEqual(normalizar("  Ana López  "), "Ana López")
""",
    }
    for name, value in files.items():
        (root / name).write_text(value)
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
    writable = "nombre.py"
    advisors = None

    def permission(req, invocation):
        if not getattr(req, "managed_approval_required", False):
            if req.kind == "read" and (root / req.path).resolve().is_relative_to(root):
                return PermissionDecisionApproveOnce()
            if (
                req.kind == "write"
                and (root / req.file_name).resolve() == root / writable
            ):
                return PermissionDecisionApproveOnce()
            if req.kind == "shell" and req.full_command_text.strip() == check:
                return PermissionDecisionApproveOnce()
        return PermissionDecisionReject(
            feedback="Solo el archivo asignado y el check indicado."
        )

    async def review(state):
        findings = await advisors.review(state) if advisors else None
        if state["iteration"] == 1:
            assert (root / "test_nombre.py").read_text() == files["test_nombre.py"]
            if advisors:
                return findings
            return [
                dict(
                    id="F-1",
                    category="missing_test",
                    description="Falta comprobar dos espacios interiores.",
                    evidence="test_exteriores solo contiene un espacio entre Ana y López.",
                )
            ]
        # The new regression must actually detect collapsing consecutive spaces.
        with tempfile.TemporaryDirectory() as mutant:
            shutil.copy(root / "test_nombre.py", mutant)
            Path(mutant, "nombre.py").write_text(
                "def normalizar(nombre):\n    return ' '.join(nombre.split())\n"
            )
            code, output = await run(mutant, check.split(), 10)
            assert (
                code == 1
                and "FAIL: test_interiores" in output
                and "ERROR:" not in output
            ), output
        return findings if advisors else []

    async def refine(state):
        nonlocal writable
        writable = "test_nombre.py"
        if advisors:
            if (
                len(state["findings"]) != 1
                or state["findings"][0]["category"] != "missing_test"
            ):
                raise RuntimeError("Fuera del alcance de la prueba")
            return await advisors.refine(state)
        return dict(
            finding_ids=["F-1"],
            objective="Añade únicamente un test_interiores en test_nombre.py. Ejecuta "
            + check,
            acceptance_criteria=[
                "normalizar('  Ana  López  ') debe dar 'Ana  López' conservando DOS espacios internos. Conserva test_exteriores. No modifiques nombre.py."
            ],
        )

    client = CopilotClient(
        connection=StdioRuntimeConnection(path=shutil.which("copilot")),
        working_directory=str(root),
    )
    await client.start()
    try:
        if independent:
            advisors = Advisors(
                client, lambda: {name: (root / name).read_text() for name in files}
            )
        state = dict(
            task_id=task,
            spec=f"""OBJETIVO: {spec}
En la primera iteración implementa solo nombre.py. No edites las pruebas hasta recibir una revisión.
Ejecuta exactamente {check}. En el primer informe registra como único pendiente F-1 de categoría missing_test la ausencia de cobertura de dos espacios interiores. Si el host aprueba añadir cobertura, usa el nombre test_interiores en test_nombre.py y conserva test_exteriores. En el siguiente informe indica si se resolvió y deja vacía la lista si ya está resuelto.""",
            attempt=1,
            max_attempts=1,
            max_iterations=2,
            repo_dir=str(root),
            skill_directories=[],
            model=model,
        )
        opts = dict(
            copilot_client=client,
            timeout_s=180,
            debug=True,
            gate_command=check.split(),
            review=review,
            refine=refine,
            session_options=dict(
                on_permission_request=permission,
                enable_config_discovery=False,
                skip_custom_instructions=True,
                enable_file_hooks=False,
            ),
        )
        result = await run_refinement(state, {"configurable": opts})
        events = result["telemetry"]
        sid = events[0]["session_id"]
        roles = advisors.events if advisors else []
        ids = {sid, *(r["session_id"] for r in roles)}
        deleted = bool(sid) and not ids.intersection(
            s.session_id for s in await client.list_sessions()
        )
        print(
            json.dumps(
                dict(
                    task_id=task,
                    review_mode="copilot" if independent else "host regression fixture",
                    advisors=roles,
                    deleted=deleted,
                    **{
                        k: result[k]
                        for k in (
                            "reason",
                            "telemetry",
                            "history",
                            "usage",
                            "finding_history",
                            "gate_ok",
                            "needs_human",
                        )
                    },
                ),
                ensure_ascii=False,
                indent=2,
            ),
            flush=True,
        )
        if advisors:
            assert [r["role"] for r in roles] == [
                "review-agent",
                "refinement-agent",
                "review-agent",
            ] and len(ids) == 4
        assert deleted and result["gate_ok"] and not result["needs_human"]
        assert [e["session_id"] for e in events] == [sid, sid] and sum(
            e["turns"] for e in events
        ) == 4
        assert [
            h["closeout"]["pending_points_identified"] for h in result["history"]
        ] == [True, False]
        assert all(
            (root / n).read_text() == files[n] for n in ("spec.md", "task_plan.md")
        )
    finally:
        await client.stop()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--advisors", action="store_true")
    parser.add_argument("--model", default="auto")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="sdd-refine-") as directory:
        asyncio.run(exercise(Path(directory), args.advisors, args.model))
