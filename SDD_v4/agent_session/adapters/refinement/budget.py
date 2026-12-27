"""One usage meter shared by the executor and its temporary advisors."""

import math
from contextvars import ContextVar
from time import monotonic

current_budget = ContextVar("refinement_budget", default=None)


class BudgetStop(Exception):
    pass


class Budget:
    def __init__(self, options):
        self.started = monotonic()
        self.timeout = options.get("total_timeout_s", 600)
        self.max_cost = options.get("max_sdk_cost")
        self.max_context = options.get("max_context_ratio")
        for value in (self.timeout, self.max_cost, self.max_context):
            if value is not None and (
                type(value) not in (int, float)
                or not math.isfinite(value)
                or value <= 0
            ):
                raise ValueError("Invalid budget")
        if (
            self.timeout is None
            or self.max_context is not None
            and self.max_context > 1
        ):
            raise ValueError("Invalid budget")
        self.usage = {}
        self.seen = set()
        self.cost = 0.0
        self.peak = 0.0

    def observe(self, role, event):
        kind = getattr(event.type, "value", event.type)
        data = event.data
        if kind == "assistant.usage":
            value = getattr(data, "cost", None)
            if value is not None and math.isfinite(value) and value >= 0:
                call_id = getattr(data, "api_call_id", None) or getattr(
                    event, "id", None
                )
                if call_id and call_id in self.seen:
                    return
                if call_id:
                    self.seen.add(call_id)
                self.cost += value
                entry = self.usage.setdefault(role, {})
                entry["cost"] = entry.get("cost", 0.0) + value
                entry["samples"] = entry.get("samples", 0) + 1
        elif (
            kind == "session.usage_info"
            and data.token_limit > 0
            and data.current_tokens >= 0
        ):
            ratio = data.current_tokens / data.token_limit
            self.peak = max(ratio, self.peak)
            entry = self.usage.setdefault(role, {})
            entry["context_peak"] = max(ratio, entry.get("context_peak", 0))

    def check(self):
        if monotonic() - self.started >= self.timeout:
            raise BudgetStop("time_limit")
        if self.max_cost is not None and self.cost >= self.max_cost:
            raise BudgetStop("cost_limit")
        if self.max_context is not None and self.peak >= self.max_context:
            raise BudgetStop("context_limit")

    def snapshot(self):
        return dict(
            duration_ms=int(1000 * (monotonic() - self.started)),
            sdk_cost=self.cost
            if any("cost" in item for item in self.usage.values())
            else None,
            context_peak=self.peak
            if any("context_peak" in item for item in self.usage.values())
            else None,
            roles=self.usage,
        )


async def metered_send(raw, role, prompt, timeout):
    meter = current_budget.get()
    if meter is None:
        return await raw.send_and_wait(prompt, timeout=timeout)
    meter.check()
    samples = meter.usage.get(role, {}).get("samples", 0)
    context_seen = False

    def observe(event):
        nonlocal context_seen
        meter.observe(role, event)
        if (
            getattr(event.type, "value", event.type) == "session.usage_info"
            and event.data.token_limit > 0
        ):
            context_seen = True

    if not hasattr(raw, "on") and (
        meter.max_cost is not None or meter.max_context is not None
    ):
        raise BudgetStop("usage_unavailable")
    unsubscribe = raw.on(observe) if hasattr(raw, "on") else None
    try:
        response = await raw.send_and_wait(prompt, timeout=timeout)
        meter.check()
        if (
            meter.max_cost is not None
            and meter.usage.get(role, {}).get("samples", 0) == samples
        ):
            raise BudgetStop("cost_unavailable")
        if meter.max_context is not None and not context_seen:
            raise BudgetStop("context_unavailable")
        return response
    finally:
        if unsubscribe:
            unsubscribe()
