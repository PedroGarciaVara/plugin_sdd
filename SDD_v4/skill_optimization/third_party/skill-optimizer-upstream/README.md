# Skill Optimizer

> A bad skill run is not just a bad answer. It is training data.

Skill Optimizer is a domain-general **Agent Skill meta-optimizer**. It turns execution traces, user corrections, eval failures, and existing `SKILL.md` files into safe, reviewable, testable improvements to other skills.

You do not use it to do the original task. You use it after the task exposed something worth making durable.

The point is simple: stop fixing the same agent behavior by hand. Convert the evidence into a smaller patch, a clearer trigger, and validation cases that catch the failure next time.

## What it does

Skill Optimizer helps answer questions like:

- What went wrong in the last skill run?
- Which parts of the current conversation should become durable skill instructions?
- Is this a one-off user instruction or a reusable workflow rule?
- Should the skill description change so it triggers more accurately?
- What patch should be applied to `SKILL.md`?
- What validation cases prevent the same mistake next time?
- Which domain-specific gates are required without turning the core skill into a giant checklist?

It is inspired by the idea that a skill can be more than a narrow workflow: it can also be an analysis framework for creating, modifying, validating, and packaging other skills.

## Core idea

```text
Execution evidence
      ↓
Evidence ledger
      ↓
Root cause and reusable-rule classification
      ↓
Reviewable patch or revised SKILL.md
      ↓
Trigger evals and validation cases
      ↓
Safer next run
```

The core skill stays generic. Domain-specific checks live in compact adapters under:

```text
skills/skill-optimizer/references/adapters/
```

## Repository layout

```text
.
├── skills/skill-optimizer/          # Installable Agent Skill source
│   ├── SKILL.md
│   ├── CHANGELOG.md
│   └── references/
│       ├── universal-optimization-lens.md
│       ├── domain-adapter-patterns.md
│       ├── eval-method.md
│       └── adapters/
├── evals/skillsbench_style/         # Local deterministic benchmark
├── examples/                        # Example target skills, transcripts, outputs
├── docs/                            # Design, adapters, evaluation, packaging
├── scripts/package_skill.py         # Builds dist/skill-optimizer.zip
└── dist/skill-optimizer.zip         # Installable skill package
```

## Quick Start

Run the following command:

```bash
npx skills add Undertone0809/skill-optimizer
```

## Use cases

### 1. The release skill moved too fast

You said: "Run the release."

The agent created a tag before CI was green. You corrected it: publish requires explicit approval.

Skill Optimizer turns that correction into:

- an evidence ledger: what happened, why it mattered, and what the user corrected
- a small `SKILL.md` patch: CI must be checked before tagging, publish requires explicit approval
- validation cases: "CI red must block tag", "dry-run must not publish", "approval must be asked before irreversible action"

Effect: the next run does not depend on the agent remembering your correction. The release skill owns the gate.

### 2. A skill triggers in the wrong situations

You have a skill that should run for "turn this conversation into a reusable workflow", but it also triggers when the user only wants a one-off summary.

Skill Optimizer audits the frontmatter description and creates trigger evals:

- should trigger: "make this workflow reusable", "package this as a skill", "optimize this skill after the failed run"
- should not trigger: "summarize this conversation", "run the release skill", "write a short answer"
- ambiguous cases: when another skill should win

Effect: the skill becomes easier to discover without becoming noisy.

### 3. A one-off preference almost became a permanent rule

You told the agent: "For this customer, keep the reply under 80 words."

That may be a task-specific constraint, not a universal rule. Skill Optimizer classifies the evidence before patching:

- one-off instruction
- reusable workflow rule
- user or team preference
- conflicting instruction
- open question

Effect: the target skill gets better without overfitting one unusual conversation.

### 4. A domain needs gates, but the core skill should stay generic

Customer support, finance, healthcare operations, legal intake, research, education, and software release work do not share the same risk model.

Skill Optimizer keeps the core optimization lens generic, then adds compact domain adapters only where needed:

- source of truth
- required inputs
- review owner
- approval gates
- privacy or consent constraints
- validation cases

Effect: you get domain-specific safety without turning the main skill into a 600-line checklist.

### 5. An eval failure needs to become a regression test

The benchmark says the new skill version passes normal cases but fails edge cases around approval, output format, or missing evidence.

Skill Optimizer converts the failure into:

- root-cause diagnosis
- a targeted patch
- a normal case, edge case, and regression case
- trigger evals when discovery changed

Effect: eval failures become durable improvements instead of notes in a chat thread.

### 6. A useful conversation should become a maintained skill

Sometimes the best skill spec is hidden inside a successful working session.

Skill Optimizer extracts:

- what the skill is responsible for
- when it should and should not trigger
- what inputs it needs
- which tools it may use
- what output contract users can rely on
- how to validate future changes

Effect: the workflow becomes portable, reviewable, and testable.

## Example artifacts

See the included release-maintainer example:

```text
examples/transcripts/release-maintainer-execution.md
examples/outputs/release-maintainer-optimization.md
examples/target-skills/release-maintainer/SKILL.md
```

## Local eval

Run the deterministic SkillsBench-style eval:

```bash
make eval
```

or:

```bash
python3 evals/skillsbench_style/harness.py
```

This benchmark is local and synthetic. It is **not** an official SkillsBench leaderboard run. It is useful for catching regressions in patch quality, trigger coverage, validation behavior, safety gates, and domain-adapter behavior.

Included benchmark summary from the previous run:


| Candidate                | Cases | Avg score | Median | Min   | Pass ≥0.85 | Pass ≥0.70 |
| ------------------------ | ----- | --------- | ------ | ----- | ---------- | ---------- |
| `without_skill_naive`    | 86    | 0.073     | 0.065  | 0.065 | 0 / 86     | 0 / 86     |
| `optimizer_v3_sdlc`      | 86    | 0.761     | 0.755  | 0.686 | 4 / 86     | 74 / 86    |
| `optimizer_v4_framework` | 86    | 0.740     | 0.736  | 0.676 | 0 / 86     | 72 / 86    |
| `optimizer_v4_1_adapter` | 86    | 0.955     | 0.970  | 0.880 | 86 / 86    | 86 / 86    |


## Design principles

- Optimize skills from evidence, not vague preference.
- Preserve the target skill's identity unless the user asks for a rewrite.
- Prefer small, auditable patches over broad rewrites.
- Separate one-off instructions from reusable workflow rules.
- Never silently weaken safety or approval requirements.
- Improve trigger descriptions with should-trigger and should-not-trigger evals.
- Use domain adapters only when the target domain requires them.

## Limitations

- The included eval is deterministic and keyword-based; it does not prove real-world agent performance.
- Domain adapters are compact starting points, not full legal, medical, financial, or compliance guidance.
- The optimizer should not directly modify files or perform high-impact actions unless the user explicitly asks for that and the environment supports it.

## License

MIT. See `LICENSE`.
