import sys
import unittest

from factory import AgentCloseout
from pydantic import ValidationError
from refinement import run_refinement
from test_factory import FakeSession, FakeClient, FactoryFixture

POINT = dict(
    id="F-1",
    category="missing_test",
    description="Falta comprobar espacios",
    evidence="test_nombre.py",
)


class PolicyTests(FactoryFixture):
    def test_flag_is_derived_and_contradictions_are_invalid(self):
        report = AgentCloseout.model_validate_json(
            self.closeout_json(pending_points=[POINT])
        )
        self.assertTrue(report.pending_points_identified)
        for points, flag in (
            ([], True),
            ([POINT], False),
            ([POINT, POINT], True),
            ([{**POINT, "evidence": " "}], True),
        ):
            with (
                self.subTest(points=points, flag=flag),
                self.assertRaises(ValidationError),
            ):
                AgentCloseout.model_validate_json(
                    self.closeout_json(
                        pending_points=points, pending_points_identified=flag
                    )
                )

    async def exercise(self, review_points, *, report=None, ids=("F-1",), limit=2):
        session = FakeSession(["OK", report or self.closeout_json()] * limit)
        config = self.make_config(FakeClient([session]))

        async def review(state):
            return review_points

        async def refine(state):
            return dict(
                finding_ids=list(ids),
                objective="Cubrir los espacios",
                acceptance_criteria=["Test verde"],
            )

        config["configurable"].update(review=review, refine=refine)
        result = await run_refinement(self.make_state(max_iterations=limit), config)
        self.assertTrue(session.destroyed)
        return session, result

    async def test_invalid_contract_requires_review_without_reexecution(self):
        for report in ("invalid", self.closeout_json(pending_points_identified=True)):
            session, result = await self.exercise([], report=report)
            self.assertEqual(len(session.prompts), 2)
            self.assertTrue(result["needs_human"])
            self.assertEqual(result["reason"], "invalid_report")

    async def test_unreviewed_or_reclassified_point_is_not_lost(self):
        for review in ([], [{**POINT, "category": "optimization"}]):
            _, result = await self.exercise(
                review, report=self.closeout_json(pending_points=[POINT])
            )
            self.assertTrue(result["needs_human"])
            self.assertEqual(result["reason"], "unreviewed_points")

    async def test_unknown_amendment_cannot_reach_executor(self):
        session, result = await self.exercise([POINT], ids=["unknown"])
        self.assertEqual(len(session.prompts), 2)
        self.assertEqual(result["reason"], "unmatched_amendment")

    async def test_persistent_issue_stops_at_iteration_limit(self):
        session, result = await self.exercise([POINT])
        self.assertEqual(len(session.prompts), 4)
        self.assertTrue(result["needs_human"])
        self.assertEqual(result["reason"], "iteration_limit")

    async def test_optional_improvement_is_not_executed(self):
        point = {**POINT, "category": "optimization"}
        session, result = await self.exercise([point])
        self.assertEqual(len(session.prompts), 2)
        self.assertEqual(result["backlog"], [point])
        self.assertFalse(result["needs_human"])

    async def test_failed_gate_uses_fresh_session_and_stops_at_attempt_limit(self):
        sessions = [FakeSession(["ok", self.closeout_json()]) for _ in range(2)]
        client = FakeClient(sessions)
        config = self.make_config(client, [sys.executable, "-c", "raise SystemExit(2)"])
        result = await run_refinement(self.make_state(), config)
        self.assertEqual(len(client.create_calls), 2)
        self.assertTrue(all(s.destroyed for s in sessions))
        self.assertIn("exit 2", sessions[1].prompts[0])
        self.assertEqual(result["reason"], "gate_failed")
        self.assertTrue(result["needs_human"])
        self.assertFalse(result["gate_ok"])


if __name__ == "__main__":
    unittest.main()
