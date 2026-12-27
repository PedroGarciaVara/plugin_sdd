import unittest

from refinement import run_refinement
from test_factory import FakeClient, FakeResponse, FakeSession, FactoryFixture


class RefinementTests(FactoryFixture):
    def _finding(self, category="missing_test"):
        return {
            "id": "F-1",
            "category": category,
            "description": "El cambio no incluye la prueba exigida.",
            "evidence": "No existe test para el comportamiento nuevo.",
        }

    def _closeout(self, **overrides):
        value = {
            "summary": "Implementación completada",
            "files_touched": ["base.txt"],
            "tool_calls_est": 1,
            "completed_ok": ["Cambio aplicado"],
            "weaknesses": [],
            "inconsistencies": [],
            "risks_or_unknowns": [],
            "optimization_note": None,
        }
        value.update(overrides)
        return self.closeout_json(**value)

    def _config(self, client, review, refine):
        config = self.make_config(client)
        config["configurable"]["review"] = review
        config["configurable"]["refine"] = refine
        return config

    def _closeout_value(self, result):
        closeout = result["closeout"]
        if hasattr(closeout, "model_dump"):
            return closeout.model_dump()
        if isinstance(closeout, dict):
            return closeout
        return vars(closeout)

    async def test_first_review_finding_then_empty_review_is_gate_ok(self):
        finding = self._finding()
        reviews = iter(([finding], []))
        refine_calls = []

        async def review(state):
            return next(reviews)

        async def refine(state):
            refine_calls.append(
                {
                    "findings": list(state["findings"]),
                    "finding_ids": [finding["id"] for finding in state["findings"]],
                }
            )
            return {
                "finding_ids": ["F-1"],
                "objective": "Añadir cobertura de regresión",
                "acceptance_criteria": ["La prueba debe fallar sin el cambio"],
            }

        async def implement(prompt, **kwargs):
            return FakeResponse("Cambio aplicado")

        session = FakeSession(
            [
                implement,
                self._closeout(),
                implement,
                self._closeout(),
            ]
        )
        client = FakeClient([session])
        state = self.make_state(max_iterations=2)

        result = await run_refinement(
            state,
            self._config(client, review, refine),
        )

        self.assertEqual(len(session.prompts), 4)
        self.assertTrue(session.destroyed)
        self.assertTrue(result["gate_ok"])
        self.assertFalse(result["needs_human"])
        self.assertEqual(len(result["telemetry"]), 2)
        iterations = [
            event.get("iteration", event.get("refinement_iteration"))
            for event in result["telemetry"]
        ]
        self.assertEqual(
            sorted(value for value in iterations if value is not None), [1, 2]
        )

        closeout = self._closeout_value(result)
        self.assertEqual(closeout["pending_points"], [])
        self.assertFalse(closeout["pending_points_identified"])
        self.assertIn("Añadir cobertura de regresión", session.prompts[2])
        self.assertEqual(len(client.create_calls), 1)
        self.assertEqual(result["reason"], "review_passed")
        self.assertEqual(refine_calls[0]["finding_ids"], ["F-1"])
        self.assertEqual(refine_calls[0]["findings"], [finding])

    async def test_ambiguity_escalates_without_third_turn(self):
        ambiguity = self._finding(category="ambiguity")

        async def review(state):
            return [ambiguity]

        async def refine(state):
            return {
                "finding_ids": ["F-1"],
                "objective": "Resolver la ambigüedad",
                "acceptance_criteria": ["La conducta queda definida"],
            }

        async def implement(prompt, **kwargs):
            return FakeResponse("Cambio aplicado")

        session = FakeSession(
            [
                implement,
                self._closeout(),
                implement,
                self._closeout(),
            ]
        )
        client = FakeClient([session])

        result = await run_refinement(
            self.make_state(max_iterations=2),
            self._config(client, review, refine),
        )

        self.assertEqual(len(session.prompts), 2)
        self.assertTrue(session.destroyed)
        self.assertTrue(result["needs_human"])
        self.assertTrue(result["gate_ok"])
        self.assertEqual(result["findings"], [ambiguity])
        self.assertEqual(result["reason"], "scope_review_required")
        self.assertEqual(len(result["telemetry"]), 1)

    async def test_review_exception_closes_session(self):
        async def review(state):
            raise RuntimeError("revisor no disponible")

        async def refine(state):
            self.fail("refine no debe ejecutarse tras una excepción de review")

        async def implement(prompt, **kwargs):
            return FakeResponse("Cambio aplicado")

        session = FakeSession([implement, self._closeout()])
        client = FakeClient([session])

        result = await run_refinement(
            self.make_state(max_iterations=2),
            self._config(client, review, refine),
        )

        self.assertEqual(len(session.prompts), 2)
        self.assertTrue(session.destroyed)
        self.assertTrue(result["needs_human"])
        self.assertTrue(result["gate_ok"])
        self.assertEqual(result["reason"], "review_unavailable")


if __name__ == "__main__":
    unittest.main()
