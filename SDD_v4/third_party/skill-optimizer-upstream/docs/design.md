# Design

Skill Optimizer is a meta-skill: it optimizes other skills based on evidence.

The project separates three layers:

1. Core analysis framework: evidence, root cause, durable change, patch, trigger eval, validation cases, safety.
2. Domain adapters: compact checklists for specialized domains.
3. Eval harness: deterministic checks for patch-quality regressions.

The core should stay small. Domain-specific checklists belong under `skills/skill-optimizer/references/adapters/`.

## Why not a giant checklist?

A giant checklist causes overfitting. It makes every target skill look like software release management, legal review, or medical operations even when those domains are irrelevant. The adapter pattern keeps the optimizer general while still allowing domain-aware optimization when needed.

## Output contract

A good optimization output should include diagnosis, evidence ledger, patch or revised sections, trigger evals when relevant, validation cases, and unresolved assumptions.
