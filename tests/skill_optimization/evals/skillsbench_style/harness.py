#!/usr/bin/env python3
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[4] / "SDD_v4/skill_optimization/third_party/skill-optimizer-upstream"
sys.path.insert(0, str(ROOT / 'src'))

from skill_optimizer_eval.harness import main

if __name__ == '__main__':
    directory = Path(__file__).resolve().parent
    for option, name in [('--tasks', 'tasks.jsonl'), ('--outputs', 'candidate_outputs'), ('--results', 'results_rerun.csv')]:
        if option not in sys.argv:
            sys.argv.extend([option, str(directory / name)])
    main()
