# Contributing

Contributions are welcome.

Good contributions usually improve one of these areas:

- clearer optimizer instructions
- better domain adapters
- better examples
- better trigger evals
- better patch-quality tasks
- safer approval or privacy guidance
- downstream transfer evals for real target skills

## Add a domain adapter

Create a new file under:

```text
skills/skill-optimizer/references/adapters/
```

Keep it compact and operational. Include sources of truth, required inputs, risk gates, output expectations, must-not behaviors, and validation prompts.

## Add an eval case

Append one JSON object per line to:

```text
evals/skillsbench_style/tasks.jsonl
```

Then run:

```bash
make eval
```

## Pull request checklist

- The core `SKILL.md` remains domain-general.
- Domain-specific content lives in adapters.
- Safety and approval requirements are not weakened.
- New behavior has at least one validation case.
- Eval artifacts or docs are updated when relevant.
