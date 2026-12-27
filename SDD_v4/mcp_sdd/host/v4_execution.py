"""Trusted local checks. The model never supplies commands or receipts."""

import hashlib
import os
import subprocess
import tempfile
from pathlib import Path
from uuid import UUID, uuid4

from mcp_sdd.db.models import ArchiveRecord
from mcp_sdd.execution import ExecutionService
from mcp_sdd.host_cli import _host_session_scope, handle
from mcp_sdd.host_decisions import HostDecisionService, HostPrincipal
from mcp_sdd.verification_preparation import artifact_digest
from mcp_sdd.workspace_snapshot import workspace_digest
from sqlalchemy import select
from v4_guard import ClosureError, guard, verify_receipts


def sha(data):
    return hashlib.sha256(data).hexdigest()


# Each sealed unittest validates its declared deliverables and runs the repository
# regression suite. No project imports occur in the privileged host process.
SUITE = r"""
import json, os, re, subprocess, unittest
from pathlib import Path

class Delivery(unittest.TestCase):
    def test_delivery(self):
        for output in OUTPUTS:
            self.assertTrue(Path(output).is_file() and Path(output).stat().st_size)
        python = Path("app.py").is_file() and any(Path(".").rglob("test_*.py"))
        if python:
            runner = r'''
import importlib.util, json, os, sys, unittest
class Results(unittest.TextTestResult):
    def addSuccess(self, test):
        super().addSuccess(test)
        passed.add(test.id())
passed=set()
required=json.loads(sys.argv[1])
sys.path.insert(0,os.getcwd())
suite=unittest.TestSuite()
from pathlib import Path
tests=sorted(
    path for path in Path(".").rglob("test_*.py")
    if ".sdd-worktrees" not in path.parts
    and not (len(path.parts) >= 2 and path.parts[0] == "tests" and path.parts[1] == "sdd")
)
for index, path in enumerate(tests):
    spec=importlib.util.spec_from_file_location(f"_sdd_project_test_{index}", path)
    if spec is None or spec.loader is None:
        raise ImportError(f"Cannot load {path}")
    module=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    suite.addTests(unittest.defaultTestLoader.loadTestsFromModule(module))
result=unittest.TextTestRunner(resultclass=Results).run(suite)
covered=all(any(name==test or name==test.rsplit(".",1)[-1] for test in passed) for name in required)
sys.exit(0 if result.wasSuccessful() and passed and covered else 1)
'''
            result = subprocess.run(["python3", "-I", "-B", "-c",runner,json.dumps(REQUIRED)], capture_output=True)
            self.assertEqual(result.returncode, 0)
        self.assertTrue(python or not REQUIRED)
        package = Path("package.json")
        npm = package.is_file() and json.loads(package.read_bytes()).get("scripts", {}).get("test")
        if npm or not python:
            command = ["npm", "test"] if npm else ["node", "--test"]
            result = subprocess.run(command, capture_output=True)
            self.assertEqual(result.returncode, 0)
            text = (result.stdout + result.stderr).decode(errors="replace")
            self.assertRegex(text, r"(?:[#ℹ] pass\s+[1-9]\d*\b|\b[1-9]\d* passing\b)")

if __name__ == "__main__":
    unittest.main()
"""


class Execution:
    def __init__(self, request):
        self.request = request
        self.scope = {k: request[k] for k in ("change_id", "project_name")}
        self.owner = str(uuid4())
        self.commit = request["git_commit"]
        data = self.call("execution_preflight")
        self.root = Path(data["workspace"]).resolve(strict=True)
        self.tasks = {str(t["task_id"]): t for t in data["tasks"]}
        if not self.tasks:
            raise ClosureError("No hay tareas canónicas.")
        self.env = {
            "PATH": os.environ["PATH"],
            "CI": "1",
            "PYTHONDONTWRITEBYTECODE": "1",
        }
        self.clean()
        self.paths = sorted(
            {p.split("/")[0] for p in self.git("ls-files", "-z").split("\0") if p}
        )
        self.config = sha(Path(__file__).read_bytes())
        self.context = {
            "workspace": str(self.root),
            "configuration_digest": self.config,
        }
        self.artifacts = {}

    def call(self, action, **args):
        return handle(dict(self.scope, action=action, **args))

    def git(self, *args):
        return subprocess.check_output(
            ["git", *args], cwd=self.root, env=self.env, timeout=15, text=True
        ).rstrip("\n")

    def clean(self):
        if self.git("rev-parse", "HEAD") != self.commit or self.git(
            "status", "--porcelain"
        ):
            raise ClosureError("El repositorio difiere del commit aprobado.")

    def check(self, task_id, artifact, code):
        rev = artifact["test_revision_id"]
        before = workspace_digest(str(self.root), self.paths)
        if artifact_digest(
            str(self.root), artifact["path"], str(Path(artifact["path"]).parent)
        ) != sha(code):
            raise ClosureError("El test preparado ha cambiado.")
        with tempfile.TemporaryDirectory() as home:
            proc = subprocess.Popen(
                ["python3", "-I", "-B", "-"],
                cwd=self.root,
                env={**self.env, "HOME": home},
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                start_new_session=True,
            )
            try:
                stdout, stderr = proc.communicate(code, timeout=85)
            except subprocess.TimeoutExpired:
                import signal

                os.killpg(proc.pid, signal.SIGKILL)
                proc.communicate()
                raise ClosureError(
                    "Tiempo agotado durante la comprobación de la tarea."
                )
        if before != workspace_digest(str(self.root), self.paths):
            raise ClosureError("El código cambió mientras se ejecutaban las pruebas.")
        if b"Ran 1 test in " not in stderr or proc.returncode not in (0, 1):
            raise ClosureError("El ejecutor no pudo completar la comprobación.")
        return {
            "runId": str(uuid4()),
            "taskId": task_id,
            "checkId": "test_" + rev.replace("-", ""),
            "workspace": str(self.root),
            "configurationDigest": self.config,
            "snapshotPaths": self.paths,
            "workspaceSnapshotSha256": before,
            "exitCode": proc.returncode,
            "testsRun": 1,
            "outcome": "failed" if proc.returncode else "passed",
            "gitCommit": self.commit,
            "stdoutSha256": sha(stdout),
            "stderrSha256": sha(stderr),
        }

    def prepare(self, task_id, author):
        task = self.tasks[task_id]
        args = dict(task_id=task_id, **self.context)
        if task["status"] == "done":
            row = self.call("test_preparation_status", **args)
        else:
            row = self.call("test_preparation_acquire", owner=self.owner, **args)
        if row["status"] not in ("prepared", "generating"):
            raise ClosureError("La preparación de pruebas no está disponible.")
        token = {
            "task_id": task_id,
            "owner": self.owner,
            "generation": row["generation"],
        }
        try:
            prefix = row["artifact_directory"]
            outputs = [item["path"] for item in task["expected_outputs"]]
            self.artifacts[task_id] = []
            results = []
            for rev in row["revisions"]:
                revision = rev["test_revision_id"]
                test = self.tests[revision]
                required = (
                    test["definition"]["procedure"]
                    if test["test_key"].startswith("amendment-")
                    else []
                )
                rel = prefix + "/test_" + UUID(revision).hex + ".py"
                code = (
                    f"# revision {revision}\nOUTPUTS = {outputs!r}\nREQUIRED = {required!r}\n"
                    + SUITE
                ).encode()
                artifact = {
                    "test_revision_id": revision,
                    "path": rel,
                    "sha256": sha(code),
                }
                self.artifacts[task_id].append((artifact, code))
                if row["status"] == "prepared":
                    continue
                directory = self.root
                for part in prefix.split("/"):
                    directory /= part
                    if directory.is_symlink():
                        raise ClosureError("Ruta de prueba inválida.")
                    directory.mkdir(exist_ok=True)
                with (self.root / rel).open("xb") as file:
                    file.write(code)
                exclude = self.root / self.git(
                    "rev-parse", "--git-path", "info/exclude"
                )
                if exclude.is_symlink():
                    raise ClosureError(
                        "El archivo de exclusiones de Git no es regular."
                    )
                with exclude.open("a") as file:
                    file.write("\n/" + rel + "\n")
                receipt = self.check(task_id, artifact, code)
                results.append(
                    {
                        "test_revision_id": revision,
                        "origin": "host_script",
                        "outcome": receipt["outcome"],
                        "classification": "functional"
                        if receipt["exitCode"]
                        else "existing_behavior",
                        "tests_run": 1,
                        "receipt_id": receipt["runId"],
                        "workspace_snapshot_sha256": receipt["workspaceSnapshotSha256"],
                        "stdout_sha256": receipt["stdoutSha256"],
                        "stderr_sha256": receipt["stderrSha256"],
                    }
                )
            if row["status"] == "prepared":
                return
            self.call(
                "test_preparation_seal",
                **token,
                artifacts=[a for a, _ in self.artifacts[task_id]],
                initial_results=results,
                author_session_id=author,
            )
        except Exception:
            if row["status"] == "generating":
                self.call(
                    "test_preparation_block", **token, reason="SDD_PREPARATION_FAILED"
                )
            raise

    def execute(self, request):
        if (
            set(self.tasks) != set(request["task_ids"])
            or not set(self.tasks) <= request["authors"].keys()
        ):
            raise ClosureError("Las tareas no coinciden con el plan aprobado.")
        with _host_session_scope() as session:
            guard(session, self.request)
        run = self.call("execution_start", snapshot_paths=self.paths, **self.context)
        if run["active_task_id"] or run["status"] == "blocked":
            raise ClosureError(
                "Reserva activa o bloqueada. Reconciliar en MCP-SDD antes de continuar."
            )
        catalog = self.call("verify_test_catalog")
        self.tests = {}
        for entry in catalog["tasks"]:
            for test in entry["tests"]:
                definition = test["definition"]
                if (
                    definition.get("runner") != "python_unittest"
                    or definition["execution_stage"] != "task"
                ):
                    raise ClosureError(
                        "Se necesita una prueba de entrega compatible por revisión."
                    )
                self.tests[test["test_revision_id"]] = test
        for task_id in self.tasks:
            self.prepare(task_id, request["authors"][task_id])
        while run["status"] == "running":
            run = self.call("execution_acquire", owner=self.owner)
            if run["status"] != "running":
                break
            token = {"owner": self.owner, "fence": run["fence"]}
            failed = []
            try:
                pending = self.call(
                    "execution_submitted",
                    **token,
                    task_version=run["task"]["current_version"],
                )
                tid = run["active_task_id"]
                receipts = [self.check(tid, *pair) for pair in self.artifacts[tid]]
                failed = [r for r in receipts if r["exitCode"]]
                if failed:
                    raise ClosureError("Prueba fallida en " + run["task"]["task_key"])
                with _host_session_scope() as session:
                    ids = guard(session, self.request)
                    run = ExecutionService(session).finish(
                        *ids,
                        self.owner,
                        token["fence"],
                        pending["task"]["current_version"],
                        receipts,
                    )
            except Exception:
                self.call(
                    "execution_stop",
                    **token,
                    reason="SDD_CHECK_FAILED",
                    failed_receipts=failed,
                )
                raise
        if run["status"] != "completed":
            raise ClosureError("MCP-SDD no ha completado la ejecución.")
        self.clean()
        if run["events"][-1]["action"] != "final_tests_verified":
            final = self.call("execution_begin_final_checks")
            try:
                receipts = [
                    self.check(tid, *pair)
                    for tid in self.tasks
                    for pair in self.artifacts[tid]
                ]
            except Exception:
                self.call(
                    "execution_fail_final_checks",
                    fence=final["fence"],
                    reason="SDD_FINAL_RUNNER_ERROR",
                )
                raise
            if any(r["exitCode"] for r in receipts):
                self.call(
                    "execution_fail_final_checks",
                    fence=final["fence"],
                    receipts=receipts,
                    reason="SDD_FINAL_CHECK_FAILED",
                )
                raise ClosureError("Fallaron los controles finales.")
            run = self.call(
                "execution_final_checks", fence=final["fence"], receipts=receipts
            )
        self.clean()
        self.verify(run)
        return {"run_id": run["run_id"]}

    def verify(self, run):
        if (
            run["status"] != "completed"
            or run["active_task_id"]
            or run["configuration_digest"] != self.config
            or run["snapshot_paths"] != self.paths
            or run["events"][-1]["action"] != "final_tests_verified"
            or run["events"][-1]["workspace_digest"]
            != workspace_digest(str(self.root), self.paths)
            or any(
                t["status"] != "done" for t in self.call("execution_preflight")["tasks"]
            )
        ):
            raise ClosureError("Falta evidencia vigente de cierre por tarea.")

        with _host_session_scope() as session:
            verify_receipts(session, guard(session, self.request), run, self.commit)

    def accept(self):
        run = self.call("execution_status")
        self.verify(run)
        args = {
            "current_workspace": str(self.root),
            "current_configuration_digest": self.config,
        }
        # A previous acceptance may have committed before the phase update returned.
        with _host_session_scope() as session:
            previous = session.scalars(
                select(ArchiveRecord).where(
                    ArchiveRecord.change_id == UUID(self.scope["change_id"]),
                    ArchiveRecord.status == "archived",
                )
            ).one_or_none()
            if previous and previous.archive_metadata_json.get("candidate_id"):
                return {"archive_id": str(previous.archive_record_id)}
        snapshot = self.call("snapshot_final", **args)
        (report,) = [
            r for r in snapshot["reports"] if r["report_key"] == "HOST-" + run["run_id"]
        ]
        with _host_session_scope() as session:
            ids = guard(session, self.request)
            verify_receipts(session, ids, run, self.commit)
            HostDecisionService(
                session, HostPrincipal(os.environ["MCP_SDD_HOST_USER_ID"])
            ).accept_final_validation(
                *ids,
                UUID(report["report_id"]),
                expected_report_version=report["version"],
                expected_change_version=snapshot["change_version"],
                expected_validation_digest=report["validation_digest"],
            )
            archive = session.scalars(
                select(ArchiveRecord).where(
                    ArchiveRecord.change_id == UUID(self.scope["change_id"]),
                    ArchiveRecord.verification_report_id == UUID(report["report_id"]),
                    ArchiveRecord.status == "archived",
                )
            ).one()
            return {"archive_id": str(archive.archive_record_id)}
