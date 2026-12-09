import subprocess
import sys
import unittest
from pathlib import Path


class SumaValidBasicPairsTests(unittest.TestCase):
    def test_basic_valid_pairs(self):
        root = Path.cwd()
        script = root / "gui_smoke_20261209_11" / "suma_enteros.py"
        self.assertTrue(script.is_file(), f"Falta el script esperado: {script}")

        cases = (
            (("0", "0"), b"0\n"),
            (("2", "3"), b"5\n"),
            (("12", "34"), b"46\n"),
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
