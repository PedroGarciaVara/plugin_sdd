import asyncio
from types import SimpleNamespace
from advisors import Advisors
from test_factory import FakeClient, FakeSession, FactoryFixture
from refinement import run_refinement


class MeteredSession(FakeSession):
    def on(self, handler):
        self.handler = handler
        return lambda: setattr(self, "handler", None)

    async def send_and_wait(self, prompt, **kwargs):
        event = SimpleNamespace(
            type="assistant.usage",
            data=SimpleNamespace(
                cost=0.25, api_call_id=f"{id(self)}-{len(self.prompts)}"
            ),
        )
        self.handler(event)
        self.handler(event)
        self.handler(
            SimpleNamespace(
                type="session.usage_info",
                data=SimpleNamespace(current_tokens=70, token_limit=100),
            )
        )
        return await super().send_and_wait(prompt, **kwargs)


class BudgetTests(FactoryFixture):
    async def exercise(self, **limits):
        executor = MeteredSession(["OK", self.closeout_json()])
        reviewer = MeteredSession(['{"findings":[]}'])
        client = FakeClient([executor, reviewer])
        opts = self.make_config(client)
        opts["configurable"].update(
            review=Advisors(client, lambda: {}).review, **limits
        )
        result = await run_refinement(self.make_state(), opts)
        self.assertTrue(executor.destroyed)
        self.assertIsNone(executor.handler)
        self.assertTrue(result["needs_human"])
        return result, executor, reviewer

    async def test_cost_covers_advisors_and_deduplicates_events(self):
        result, executor, reviewer = await self.exercise(max_sdk_cost=0.75)
        self.assertEqual(result["reason"], "cost_limit")
        self.assertEqual(result["usage"]["sdk_cost"], 0.75)
        self.assertTrue(reviewer.destroyed)
        self.assertEqual(len(executor.prompts), 2)

    async def test_context_limit_stops_before_report(self):
        result, executor, reviewer = await self.exercise(max_context_ratio=0.70)
        self.assertEqual(result["reason"], "context_limit")
        self.assertEqual(result["usage"]["context_peak"], 0.70)
        self.assertEqual(len(executor.prompts), 1)
        self.assertFalse(reviewer.prompts)

    async def test_absent_meter_does_not_count_as_free_usage(self):
        executor = FakeSession([])
        opts = self.make_config(FakeClient([executor]))
        opts["configurable"]["max_sdk_cost"] = 1
        result = await run_refinement(self.make_state(), opts)
        self.assertEqual(result["reason"], "usage_unavailable")
        self.assertIsNone(result["usage"]["sdk_cost"])
        self.assertTrue(executor.destroyed)

    async def test_deadline_closes_session(self):
        async def stall(*args, **kwargs):
            await asyncio.sleep(5)

        executor = FakeSession([stall])
        opts = self.make_config(FakeClient([executor]))
        opts["configurable"]["total_timeout_s"] = 0.15
        result = await run_refinement(self.make_state(), opts)
        self.assertEqual(result["reason"], "time_limit")
        self.assertTrue(result["needs_human"])
        self.assertTrue(executor.destroyed)
