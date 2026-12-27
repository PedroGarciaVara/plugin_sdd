import tempfile
from pathlib import Path
from unittest import IsolatedAsyncioTestCase

from decisions import DecisionStore
from proposal import ScopeDraft, make_proposal
from pydantic import ValidationError
from refinement import run_refinement
from test_factory import FactoryFixture, FakeClient, FakeSession

POINT = {
    "id": "F-7",
    "category": "missing_requirement",
    "description": "No hay política de duplicados",
    "evidence": "SPEC actual solo exige guardar el correo.",
}
DRAFT = {
    "finding_ids": ["F-7"],
    "objective": "Evitar altas duplicadas",
    "spec_addition": "Un correo repetido se rechaza con HTTP 409.",
    "acceptance_criteria": ["Se conserva la fila original."],
    "affected_tests": ["test_email_duplicado"],
}


class ProposalTests(IsolatedAsyncioTestCase):
    def setUp(self):
        self.home = tempfile.TemporaryDirectory()
        self.addCleanup(self.home.cleanup)
        self.store = DecisionStore(Path(self.home.name) / "decisions.db")
        self.base = {
            "task_id": "T-1",
            "spec": "Guardar correo.",
            "task_text": "Alta SQLite.",
            "spec_version": 3,
            "task_revision": 4,
            "repo_dir": "/tmp/example",
            "findings": [POINT],
        }
        self.draft = ScopeDraft.model_validate(DRAFT)

    def test_versions_and_diff(self):
        p = make_proposal(self.base, self.draft)
        self.assertEqual(p, make_proposal(self.base, self.draft))
        self.assertEqual((p["base_spec_version"], p["spec_version"]), (3, 4))
        self.assertEqual((p["base_task_revision"], p["task_revision"]), (4, 5))
        self.assertIn("HTTP 409", p["spec_diff"])
        self.assertIn("Evitar altas duplicadas", p["task_diff"])
        self.assertNotEqual(
            p["proposal_id"],
            make_proposal({**self.base, "spec_version": 4}, self.draft)["proposal_id"],
        )
        self.assertNotEqual(
            p["proposal_id"],
            make_proposal({**self.base, "repo_dir": "/tmp/other"}, self.draft)[
                "proposal_id"
            ],
        )
        self.assertNotIn("/tmp/example", str(p))
        self.assertEqual(self.base["spec"], "Guardar correo.")

    def test_scope_and_extra_authority_are_rejected(self):
        with self.assertRaises(ValidationError):
            ScopeDraft.model_validate({**DRAFT, "approved": True})
        with self.assertRaises(ValueError):
            make_proposal({**self.base, "findings": []}, self.draft)

    def test_approval_is_immutable_and_exclusive_per_base(self):
        one = make_proposal(self.base, self.draft)
        two = make_proposal(
            self.base,
            ScopeDraft.model_validate({**DRAFT, "objective": "Otra solución"}),
        )
        for p in (one, two):
            self.store.register(self.base["repo_dir"], p)
        self.store.decide(one["proposal_id"], "approve", "test-host")
        with self.assertRaises(ValueError):
            self.store.decide(one["proposal_id"], "reject", "otro")
        with self.assertRaises(ValueError):
            self.store.decide(two["proposal_id"], "approve", "otro")
        self.assertEqual(
            DecisionStore(self.store.path).read(one["proposal_id"])["decision"],
            "approve",
        )


class ScopeLoopTests(FactoryFixture):
    async def execute(self, decision):
        session = FakeSession(
            [
                "alta inicial",
                self.closeout_json(),
                "alta con validación",
                self.closeout_json(),
            ]
        )
        cfg = self.make_config(FakeClient([session]))
        state = self.make_state(
            spec_version=3, task_revision=4, task_text="Alta SQLite.", max_iterations=2
        )

        async def review(state):
            return [POINT] if state["iteration"] == 1 else []

        async def propose(state):
            return DRAFT

        with tempfile.TemporaryDirectory() as tmp:
            store = DecisionStore(Path(tmp) / "scope.sqlite")

            async def on_proposal(p):
                self.assertEqual(len(session.prompts), 2)
                if decision:
                    store.decide(p["proposal_id"], decision, "test-host")
                return True

            cfg["configurable"].update(
                review=review,
                propose_scope=propose,
                on_proposal=on_proposal,
                decision_store=store,
            )
            result = await run_refinement(state, cfg)
            saved = store.read(result["proposal"]["proposal_id"])
            self.assertEqual(saved["decision"], decision)
        self.assertTrue(session.destroyed)
        return session, result

    async def test_unrecorded_approval_or_rejection_never_changes_scope(self):
        for decision, reason in [
            (None, "approval_required"),
            ("reject", "scope_rejected"),
        ]:
            session, result = await self.execute(decision)
            self.assertEqual(result["reason"], reason)
            self.assertTrue(result["needs_human"])
            self.assertEqual(len(session.prompts), 2)
            self.assertEqual(result["spec_version"], 3)
            self.assertEqual(result["task_revision"], 4)
            self.assertNotIn("409", result["spec"])

    async def test_recorded_approval_precedes_revision_turn(self):
        session, result = await self.execute("approve")
        self.assertFalse(result["needs_human"])
        self.assertEqual(result["decisions"][0]["actor"], "test-host")
        self.assertEqual((result["spec_version"], result["task_revision"]), (4, 5))
        self.assertIn("HTTP 409", session.prompts[2])
        self.assertIn("test_email_duplicado", session.prompts[2])
        self.assertEqual(len(session.prompts), 4)

    async def test_mcp_failure_never_falls_back_to_local_authority(self):
        session = FakeSession(["alta inicial", self.closeout_json()])
        cfg = self.make_config(FakeClient([session]))
        state = self.make_state(
            spec_version=3, task_revision=4, task_text="Alta SQLite."
        )

        async def review(state):
            return [POINT]

        async def propose(state):
            return DRAFT

        def unavailable(*args):
            raise RuntimeError("offline")

        cfg["configurable"].update(
            review=review,
            propose_scope=propose,
            mcp_register=unavailable,
            decision_store=object(),
        )
        result = await run_refinement(state, cfg)
        self.assertEqual(result["reason"], "mcp_registration_failed")
        self.assertTrue(result["needs_human"] and session.destroyed)
        self.assertEqual(len(session.prompts), 2)
