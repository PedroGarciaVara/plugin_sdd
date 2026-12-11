import subprocess
import sys
import unittest
from pathlib import Path


SCRIPT_PATH = Path.cwd() / "gui_runners_20261211_18" / "suma_enteros.py"
PYTHON_BIN = sys.executable


def run_cli(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [PYTHON_BIN, str(SCRIPT_PATH), *args],
        capture_output=True,
        text=True,
        check=False,
    )


class TestSumaEnterosValidCasesParameterizedTask(unittest.TestCase):
    def test_valid_cases_parameterized(self) -> None:
        valid_cases = [
            (2, 3, 5),
            (17, 29, 46),
            (0, 0, 0),
            (0, 9, 9),
            (9, 0, 9),
            (-4, -9, -13),
            (-7, 12, 5),
            (12, -7, 5),
        ]

        for left, right, expected in valid_cases:
            with self.subTest(left=left, right=right, expected=expected):
                result = run_cli(str(left), str(right))

                self.assertEqual(result.returncode, 0)
                self.assertEqual(result.stderr, "")
                self.assertEqual(result.stdout, f"{expected}\n")


if __name__ == "__main__":
    unittest.main()
