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


class TestSumaEnterosNonIntegerOperandsTask(unittest.TestCase):
    def test_non_integer_operand_in_position_1_and_2(self) -> None:
        invalid_cases = [
            ("abc", "2"),
            ("2", "3.14"),
        ]

        for left, right in invalid_cases:
            with self.subTest(left=left, right=right):
                result = run_cli(left, right)

                self.assertNotEqual(result.returncode, 0)
                self.assertNotEqual(result.stderr, "")


if __name__ == "__main__":
    unittest.main()
