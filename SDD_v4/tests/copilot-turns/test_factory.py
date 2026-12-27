import asyncio
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


PACKAGE_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(PACKAGE_DIR))

from factory import AgentCloseout, agent_node, build_graph


class FakeResponse:
    def __init__(self, content):
        self.data = type("Data", (), {"content": content})()


class FakeSession:
    def __init__(self, responses):
        self.responses = list(responses)
        self.prompts = []
        self.destroyed = False

    async def send_and_wait(self, prompt: str, **kwargs):
        self.prompts.append(prompt)
        if not self.responses:
            raise AssertionError("FakeSession recibió más turnos de los esperados")
        response = self.responses.pop(0)
        if isinstance(response, BaseException):
            raise response
        if callable(response):
            return await response(prompt, **kwargs)
        return FakeResponse(response)

    async def destroy(self):
        self.destroyed = True


class FakeClient:
    def __init__(self, sessions):
        self.sessions = list(sessions)
        self.create_calls = []

    async def create_session(self, **kwargs):
        self.create_calls.append(kwargs)
        if not self.sessions:
            raise AssertionError("Se creó una sesión inesperada")
        return self.sessions.pop(0)


class FactoryFixture(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.repo_dir = Path(self.tmp.name)
        subprocess.run(
            ["git", "init", "-q"],
            cwd=self.repo_dir,
            check=True,
        )
        subprocess.run(
            ["git", "config", "user.email", "tests@example.invalid"],
            cwd=self.repo_dir,
            check=True,
        )
        subprocess.run(
            ["git", "config", "user.name", "Factory Tests"],
            cwd=self.repo_dir,
            check=True,
        )
        (self.repo_dir / "base.txt").write_text("base\n", encoding="utf-8")
        subprocess.run(["git", "add", "base.txt"], cwd=self.repo_dir, check=True)
        subprocess.run(
            ["git", "commit", "-q", "-m", "base"],
            cwd=self.repo_dir,
            check=True,
        )

    async def asyncTearDown(self):
        self.tmp.cleanup()

    def make_state(self, **overrides):
        state = {
            "task_id": "REQ-TEST",
            "spec": "Añade una función sin cambios externos.",
            "repo_dir": str(self.repo_dir),
            "skill_directories": [str(self.repo_dir / "skills")],
            "model": "fake-model",
            "attempt": 1,
            "max_attempts": 2,
            "telemetry": [],
        }
        state.update(overrides)
        return state

    def make_config(self, client, gate_command=None, timeout_s=1):
        if gate_command is None:
            gate_command = [sys.executable, "-c", "raise SystemExit(0)"]
        return {
            "configurable": {
                "copilot_client": client,
                "gate_command": gate_command,
                "timeout_s": timeout_s,
            }
        }

    def closeout_json(self, **overrides):
        value = {
            "summary": "Implementación completada",
            "files_touched": ["base.txt"],
            "tool_calls_est": 1,
            "completed_ok": ["Edición del archivo"],
            "weaknesses": [],
            "inconsistencies": [],
            "risks_or_unknowns": [],
            "optimization_note": None,
        }
        value.update(overrides)
        return json.dumps(value)

    def command_update(self, command):
        update = getattr(command, "update", None)
        self.assertIsInstance(update, dict)
        return update


class FactoryTests(FactoryFixture):
    async def test_success_two_turns_diff_before_closeout_and_closeout_is_pydantic(
        self,
    ):
        async def implement(prompt, **kwargs):
            (self.repo_dir / "base.txt").write_text(
                "base\ncambio real\n", encoding="utf-8"
            )
            return FakeResponse("Cambio implementado")

        session = FakeSession([implement, self.closeout_json()])
        client = FakeClient([session])

        graph = build_graph()
        result = await graph.ainvoke(
            self.make_state(),
            self.make_config(client),
        )

        self.assertIsInstance(result, dict)
        self.assertEqual(len(session.prompts), 2)
        self.assertEqual(len(client.create_calls), 1)
        opts = client.create_calls[0]
        self.assertNotIn("agents", opts)
        self.assertEqual(opts["system_message"]["mode"], "append")
        self.assertIn("worktree", opts["system_message"]["content"])
        self.assertEqual(opts["working_directory"], str(self.repo_dir))
        self.assertEqual(opts["model"], "fake-model")
        self.assertEqual(
            opts["skills"]["directories"], self.make_state()["skill_directories"]
        )
        self.assertNotIn("base.txt", session.prompts[0])
        self.assertIn("base.txt", session.prompts[1])
        for key in ("completed_ok", "weaknesses", "inconsistencies"):
            self.assertIn(key, session.prompts[1])
        combined_prompts = "\n".join(session.prompts)
        self.assertIn("base.txt", combined_prompts)
        self.assertIn("diff", combined_prompts.lower())
        self.assertTrue(result["gate_ok"])
        self.assertIsInstance(result["closeout"], AgentCloseout)
        self.assertFalse(result["needs_human"])

        events = result["telemetry"]
        self.assertEqual(events[-1]["node"], "agent")
        self.assertEqual(events[-1]["attempt"], 1)
        self.assertGreaterEqual(events[-1]["duration_ms"], 0)
        self.assertTrue(events[-1]["has_diff"])
        self.assertTrue(events[-1]["closeout_parse_ok"])
        self.assertFalse(events[-1]["parse_error"])
        self.assertTrue(session.destroyed)

    async def test_send_exception_and_timeout_destroy_session(self):
        exception_session = FakeSession([RuntimeError("SDK falló")])
        exception_client = FakeClient([exception_session])
        failure = await agent_node(
            self.make_state(), self.make_config(exception_client)
        )
        self.assertEqual(failure.goto, "static_gate")
        self.assertIn("RuntimeError", failure.update["execution_error"])
        self.assertTrue(exception_session.destroyed)

        async def never_respond(prompt, **kwargs):
            await asyncio.sleep(5)
            return FakeResponse("{}")

        timeout_session = FakeSession([never_respond])
        timeout_client = FakeClient([timeout_session])
        timeout = await agent_node(
            self.make_state(), self.make_config(timeout_client, timeout_s=0.05)
        )
        self.assertEqual(timeout.goto, "static_gate")
        self.assertIn("TimeoutError", timeout.update["execution_error"])
        self.assertTrue(timeout_session.destroyed)

    async def test_malformed_and_markdown_responses_mark_parse_error(self):
        malformed = FakeSession(
            [
                "Voy a implementar el cambio.",
                "No es JSON",
            ]
        )
        malformed_update = self.command_update(
            await agent_node(
                self.make_state(),
                self.make_config(FakeClient([malformed])),
            )
        )
        malformed_events = malformed_update["telemetry"]
        self.assertFalse(malformed_events[-1]["closeout_parse_ok"])
        self.assertTrue(malformed_events[-1]["parse_error"])

        markdown = FakeSession(
            [
                "Voy a implementar el cambio.",
                "```\n" + self.closeout_json() + "\n```",
            ]
        )
        markdown_update = self.command_update(
            await agent_node(
                self.make_state(),
                self.make_config(FakeClient([markdown])),
            )
        )
        markdown_events = markdown_update["telemetry"]
        self.assertEqual(
            markdown_update["closeout"].summary, "Implementación completada"
        )
        self.assertTrue(markdown_events[-1]["parse_error"])
        self.assertFalse(markdown_events[-1]["closeout_parse_ok"])

    async def test_second_turn_failure_always_cleans_up_and_routes_to_gate(self):
        session = FakeSession(["OK", RuntimeError("error")])
        command = await agent_node(
            self.make_state(), self.make_config(FakeClient([session]))
        )
        self.assertEqual(command.goto, "static_gate")
        self.assertNotIn("gate_ok", command.update)
        self.assertTrue(session.destroyed)
        self.assertEqual(len(session.prompts), 2)
        self.assertTrue(command.update["execution_error"])

    async def test_report_phase_blocks_tools_and_uses_previous_context(self):
        client = FakeClient([])

        async def implement(prompt, **kwargs):
            hook = client.create_calls[0]["hooks"]["handlers"]["on_pre_tool_use"]
            self.assertIsNone(hook({"toolName": "edit"}, {}))
            self.assertIn("REQ-TEST", prompt)
            return FakeResponse("Listo")

        async def summarize(prompt, **kwargs):
            hook = client.create_calls[0]["hooks"]["handlers"]["on_pre_tool_use"]
            self.assertEqual(
                hook({"toolName": "edit"}, {})["permissionDecision"], "deny"
            )
            self.assertNotIn("REQ-TEST", prompt)
            return FakeResponse(self.closeout_json())

        client.sessions.append(FakeSession([implement, summarize]))
        command = await agent_node(self.make_state(), self.make_config(client))
        self.assertEqual(command.goto, "static_gate")
        self.assertIsNone(command.update["execution_error"])
        self.assertEqual(command.update["telemetry"][0]["execution_tools"], ["edit"])
        self.assertFalse(command.update["telemetry"][0]["has_diff"])
        self.assertNotIn("gate_ok", command.update)

    async def test_agent_closeout_cannot_change_gate_ok(self):
        (self.repo_dir / "base.txt").write_text(
            "base\nfalló el gate\n", encoding="utf-8"
        )
        session = FakeSession(
            [
                "Cambio aplicado.",
                self.closeout_json(
                    gate_ok=True,
                    needs_human=False,
                ),
            ]
        )
        failing_gate = [sys.executable, "-c", "raise SystemExit(7)"]

        graph = build_graph()
        result = await graph.ainvoke(
            self.make_state(max_attempts=1),
            self.make_config(FakeClient([session]), gate_command=failing_gate),
        )

        self.assertFalse(result["gate_ok"])
        self.assertTrue(result["needs_human"])
        self.assertTrue(result["telemetry"][0]["parse_error"])

    async def test_retry_uses_clean_new_session_and_escalates_at_limit(self):
        first = FakeSession(["Primer intento", self.closeout_json()])
        second = FakeSession(["Segundo intento", self.closeout_json()])
        client = FakeClient([first, second])
        failing_gate = [sys.executable, "-c", "raise SystemExit(9)"]

        graph = build_graph()
        retry_result = await graph.ainvoke(
            self.make_state(),
            self.make_config(client, gate_command=failing_gate),
        )
        self.assertFalse(retry_result["gate_ok"])
        self.assertTrue(retry_result["needs_human"])
        self.assertEqual(retry_result["attempt"], 2)
        self.assertEqual(len(client.create_calls), 2)
        self.assertEqual([len(s.prompts) for s in (first, second)], [2, 2])
        self.assertEqual([e["attempt"] for e in retry_result["telemetry"]], [1, 2])
        self.assertIn("exit 9", second.prompts[0])
        self.assertTrue(first.destroyed)
        self.assertTrue(second.destroyed)


if __name__ == "__main__":
    unittest.main()
