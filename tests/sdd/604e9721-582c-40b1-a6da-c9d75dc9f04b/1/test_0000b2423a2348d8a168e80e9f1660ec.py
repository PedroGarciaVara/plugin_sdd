import subprocess
import sys
import unittest
from pathlib import Path


class ValidSumMatrixTests(unittest.TestCase):
    def test_cli_prints_exact_sums_for_explicit_operand_matrix(self):
        script = Path.cwd() / "gui_smoke_20261209_10" / "suma_enteros.py"
        self.assertTrue(script.is_file(), f"Falta el script esperado: {script}")
        cases = (
            (("0", "0"), b"0\n"),
            (("2", "3"), b"5\n"),
            (("17", "29"), b"46\n"),
            (("125", "875"), b"1000\n"),
            (("-4", "-9"), b"-13\n"),
            (("-123", "-456"), b"-579\n"),
            (("7", "-7"), b"0\n"),
            (("40", "-13"), b"27\n"),
            (("-18", "5"), b"-13\n"),
            (
                ("18446744073709551616", "36893488147419103232"),
                b"55340232221128654848\n",
            ),
        )

        for arguments, expected_stdout in cases:
            with self.subTest(arguments=arguments):
                result = subprocess.run(
                    [sys.executable, str(script), *arguments],
                    capture_output=True,
                    timeout=10,
                )
                self.assertEqual(result.returncode, 0)
                self.assertEqual(result.stdout, expected_stdout)
                self.assertEqual(result.stderr, b"")


if __name__ == "__main__":
    unittest.main()
