# Packaging

The installable skill package should contain exactly one top-level folder named `skill-optimizer`.

The repo package contains source, docs, examples, and evals. The installable skill package is generated into `dist/skill-optimizer.zip`.

Run:

```bash
make package
```

This calls `scripts/package_skill.py` and writes `dist/skill-optimizer.zip`.
