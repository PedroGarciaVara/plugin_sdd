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


class TestSumaEnterosBigintPrecisionTask(unittest.TestCase):
    def test_bigint_precision_with_operands_gte_20_digits(self) -> None:
        cases = [
            ("12345678901234567890", "98765432109876543210"),
            ("99999999999999999999", "11111111111111111111"),
        ]

        for left, right in cases:
            with self.subTest(left=left, right=right):
                result = run_cli(left, right)
                expected = int(left) + int(right)

                self.assertEqual(result.returncode, 0)
                self.assertEqual(result.stderr, "")
                self.assertEqual(result.stdout, f"{expected}\n")


if __name__ == "__main__":
    unittest.main()
