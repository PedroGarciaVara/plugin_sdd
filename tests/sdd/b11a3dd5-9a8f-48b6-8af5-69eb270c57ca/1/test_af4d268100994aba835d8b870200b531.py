import subprocess
import sys
import unittest
from pathlib import Path


class SumaBeyondInt64Tests(unittest.TestCase):
    def test_exact_sums_beyond_int64(self):
        root = Path.cwd()
        script = root / "gui_smoke_20261209_11" / "suma_enteros.py"
        self.assertTrue(script.is_file(), f"Falta el script esperado: {script}")

        cases = (
            (("9223372036854775808", "1"), b"9223372036854775809\n"),
            (("-9223372036854775809", "2"), b"-9223372036854775807\n"),
        )
        for argv, expected_stdout in cases:
            with self.subTest(argv=argv):
                result = subprocess.run(
                    [sys.executable, str(script), *argv],
                    cwd=root,
                    input=b"",
                    capture_output=True,
                    timeout=10,
                )
                self.assertEqual(result.stdout, expected_stdout)
                self.assertEqual(result.stderr, b"")
                self.assertEqual(result.returncode, 0)


if __name__ == "__main__":
    unittest.main()
