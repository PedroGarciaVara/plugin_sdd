import json
from pydantic import ValidationError

from advisors import Advisors
from factory import AgentCloseout
from test_factory import FakeClient, FakeSession, FactoryFixture
from test_policy import POINT


class AdvisorTests(FactoryFixture):
    async def test_roles_have_distinct_sessions_and_deny_tools(self):
        plan = {
            "finding_ids": ["F-1"],
            "objective": "Añadir caso",
            "acceptance_criteria": ["Detecta la regresión"],
        }
        sessions = [
            FakeSession([json.dumps(answer)])
            for answer in ({"findings": [POINT]}, plan, {"findings": []})
        ]
        for i, session in enumerate(sessions):
            session.session_id = str(i)
        client = FakeClient(sessions)
        roles = Advisors(client, lambda: {"example": "fixture"})
        state = self.make_state(
            closeout=AgentCloseout.model_validate_json(self.closeout_json()),
            iteration=1,
            evidence="mock.diff",
        )
        state["findings"] = await roles.review(state)
        self.assertEqual(state["findings"], [POINT])
        self.assertEqual(await roles.refine(state), plan)
        state["iteration"] = 2
        self.assertEqual(await roles.review(state), [])
        self.assertEqual(
            [o["agent"] for o in client.create_calls],
            ["review-agent", "refinement-agent", "review-agent"],
        )
        self.assertEqual([e["session_id"] for e in roles.events], ["0", "1", "2"])
        for session, opts in zip(sessions, client.create_calls):
            self.assertTrue(session.destroyed)
            self.assertEqual(opts["available_tools"], [])
            result = await opts["hooks"]["on_pre_tool_use"]({"toolName": "edit"}, {})
            self.assertEqual(result["permissionDecision"], "deny")

    async def test_invalid_review_is_not_approval(self):
        session = FakeSession(['{"findings":[],"gate_ok":true}'])
        roles = Advisors(FakeClient([session]), lambda: {})
        with self.assertRaises(ValidationError):
            await roles.review(
                self.make_state(
                    closeout=AgentCloseout.model_validate_json(self.closeout_json()),
                    iteration=1,
                    evidence="mock.diff",
                )
            )
        self.assertTrue(session.destroyed)
        self.assertEqual(roles.events, [])
