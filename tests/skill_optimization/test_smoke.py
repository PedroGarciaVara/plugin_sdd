import json
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2] / "SDD_v4/skill_optimization/third_party/skill-optimizer-upstream"


class SmokeTests(unittest.TestCase):
    def test_skill_md_exists(self):
        self.assertTrue((ROOT / 'skills/skill-optimizer/SKILL.md').exists())

    def test_tasks_jsonl_valid(self):
        tasks = Path(__file__).parent / 'evals/skillsbench_style/tasks.jsonl'
        count = 0
        for line in tasks.read_text(encoding='utf-8').splitlines():
            if line.strip():
                obj = json.loads(line)
                self.assertIn('id', obj)
                self.assertIn('target_skill', obj)
                count += 1
        self.assertGreaterEqual(count, 1)

    def test_harness_runs(self):
        out = Path(__file__).parent / 'evals/skillsbench_style/results_rerun_test.csv'
        if out.exists():
            out.unlink()
        subprocess.run([
            sys.executable,
            str(Path(__file__).parent / 'evals/skillsbench_style/harness.py'),
            '--results', str(out),
        ], cwd=ROOT, check=True)
        self.assertTrue(out.exists())
        out.unlink()


if __name__ == '__main__':
    unittest.main()
