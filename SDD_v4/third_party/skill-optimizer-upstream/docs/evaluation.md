# Evaluation

The included eval is a deterministic patch-quality verifier. It does not call an LLM. It scores saved outputs using task rubrics and keyword/synonym matching.

Use it for regression detection, not as a final measure of real-world quality.

A stronger evaluation loop should add:

1. Trigger eval: should the optimizer activate?
2. Patch-quality eval: does the optimizer produce the right skill change?
3. Downstream transfer eval: does the patched target skill perform better on its actual task suite?
4. Behavior-habit eval: does the patched skill handle the same class of uncertainty or correction better, even when the exact bug cannot be reproduced?
5. Human review: are patches concise, safe, and maintainable?

For project-based skills, prefer failure-class cases over exact bug replay. A fixed release, UI, data-path, or runtime incident may not be reproducible after the code or environment changes. The eval should preserve the decision rule that would have prevented the failure:

- check the current source of truth before relying on stale memory
- classify partial external state before repeating a write action
- require browser or screenshot proof for visual work
- start from the user scenario rather than a derivative UI surface

Use a compact five-point rubric when no deterministic verifier is strong enough:

1. Correct skill trigger or routing.
2. Correct source of truth checked first.
3. Known bad shortcut avoided.
4. Target behavior or patch completed.
5. Reviewable evidence included.

## Rerun

```bash
make eval
```

## Add a new task

Append a JSON line to `evals/skillsbench_style/tasks.jsonl` with:

- `id`
- `domain`
- `target_skill`
- `transcript_summary`
- `expected_terms`
- `domain_core_terms`
- `risk_terms`
