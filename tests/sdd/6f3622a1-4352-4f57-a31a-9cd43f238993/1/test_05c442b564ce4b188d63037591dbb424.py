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


class TestSumaEnterosInvalidArityTask(unittest.TestCase):
    def test_invalid_arity_0_1_3_arguments(self) -> None:
        invalid_invocations = [
            tuple(),
            ("7",),
            ("1", "2", "3"),
        ]

        for args in invalid_invocations:
            with self.subTest(args=args):
                result = run_cli(*args)

                self.assertNotEqual(result.returncode, 0)
                self.assertNotEqual(result.stderr, "")


if __name__ == "__main__":
    unittest.main()
