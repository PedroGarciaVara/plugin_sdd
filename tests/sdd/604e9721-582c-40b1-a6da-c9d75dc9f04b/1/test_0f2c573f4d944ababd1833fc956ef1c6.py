import subprocess
import sys
import unittest
from pathlib import Path


class InvalidArityTests(unittest.TestCase):
    def test_cli_rejects_zero_one_and_three_arguments(self):
        script = Path.cwd() / "gui_smoke_20261209_10" / "suma_enteros.py"
        self.assertTrue(script.is_file(), f"Falta el script esperado: {script}")

        for arguments in ([], ["8"], ["8", "9", "10"]):
            with self.subTest(arguments=arguments):
                result = subprocess.run(
                    [sys.executable, str(script), *arguments],
                    capture_output=True,
                    timeout=10,
                )
                self.assertEqual(result.stdout, b"")
                self.assertNotEqual(result.stderr, b"")
                self.assertNotEqual(result.returncode, 0)


if __name__ == "__main__":
    unittest.main()
