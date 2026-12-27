# SkillsBench-style Local Eval

This directory contains a deterministic, API-free eval for the Skill Optimizer project.

It is inspired by SkillsBench-style evaluation, but it is **not** an official SkillsBench leaderboard run. It checks whether saved candidate outputs include evidence, patch quality, trigger boundaries, validation cases, safety, domain-core gates, and case-specific expected changes.

## Run

From the repository root:

```bash
python evals/skillsbench_style/harness.py
```

or:

```bash
make eval
```

The rerun writes `evals/skillsbench_style/results_rerun.csv`.

## Current included benchmark

The included task suite has 86 synthetic skill-optimization tasks across 11 domains:

- Software and AI workflows
- Healthcare operations
- Legal and compliance
- Finance and accounting
- Research and knowledge work
- Education and training
- Customer support and sales
- HR and people operations
- Operations and supply chain
- Creative, brand, and content
- Document and data processing

The strongest included candidate is `optimizer_v4_1_adapter`, which combines the generic optimization framework with compact domain adapters.
