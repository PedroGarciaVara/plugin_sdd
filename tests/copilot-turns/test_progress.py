import unittest

from refinement import run_refinement
from test_factory import FakeClient, FakeResponse, FakeSession, FactoryFixture


class ProgressTests(FactoryFixture):
    def _finding(self, finding_id):
        return {
            "id": finding_id,
            "category": "missing_test",
            "description": "La implementación carece de una prueba.",
            "evidence": "No existe test para el comportamiento nuevo.",
        }

    def _config(self, client, review, refine):
        config = self.make_config(client)
        config["configurable"]["review"] = review
        config["configurable"]["refine"] = refine
        return config

    async def test_successive_reviews_preserve_canonical_finding_and_stop_at_no_progress(
        self,
    ):
        first = self._finding("F-1")
        second = self._finding("F-2")
        reviews = iter(([first], [second]))

        async def review(state):
            return next(reviews)

        async def refine(state):
            return {
                "finding_ids": [state["findings"][0]["id"]],
                "objective": "Añadir la prueba de regresión",
                "acceptance_criteria": [
                    "Debe existir una prueba para el comportamiento nuevo"
                ],
            }

        async def implement(prompt, **kwargs):
            return FakeResponse("Cambio aplicado")

        session = FakeSession(
            [
                implement,
                self.closeout_json(),
                implement,
                self.closeout_json(),
            ]
        )
        client = FakeClient([session])

        result = await run_refinement(
            self.make_state(max_iterations=5),
            self._config(client, review, refine),
        )

        self.assertEqual(len(session.prompts), 4)
        self.assertTrue(session.destroyed)
        self.assertEqual(result["reason"], "no_progress")
        self.assertTrue(result["needs_human"])
        if "gate_ok" in result:
            self.assertTrue(result["gate_ok"])

        history = result["finding_history"]
        self.assertEqual(len(history), 2)
        self.assertTrue(all(isinstance(record, dict) for record in history))
        self.assertEqual(
            [record["canonical_id"] for record in history],
            ["F-1", "F-1"],
        )
        self.assertEqual(
            [record["observed_id"] for record in history],
            ["F-1", "F-2"],
        )

    async def test_resolved_finding_in_second_review_passes(self):
        first = self._finding("F-1")
        reviews = iter(([first], []))

        async def review(state):
            return next(reviews)

        async def refine(state):
            return {
                "finding_ids": [state["findings"][0]["id"]],
                "objective": "Añadir la prueba de regresión",
                "acceptance_criteria": [
                    "Debe existir una prueba para el comportamiento nuevo"
                ],
            }

        async def implement(prompt, **kwargs):
            return FakeResponse("Cambio aplicado")

        session = FakeSession(
            [
                implement,
                self.closeout_json(),
                implement,
                self.closeout_json(),
            ]
        )
        client = FakeClient([session])

        result = await run_refinement(
            self.make_state(max_iterations=5),
            self._config(client, review, refine),
        )

        self.assertEqual(len(session.prompts), 4)
        self.assertTrue(session.destroyed)
        self.assertEqual(result["reason"], "review_passed")
        self.assertFalse(result["needs_human"])


if __name__ == "__main__":
    unittest.main()
