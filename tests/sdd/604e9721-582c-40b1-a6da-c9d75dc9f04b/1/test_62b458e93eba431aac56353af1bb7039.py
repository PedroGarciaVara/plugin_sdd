import subprocess
import sys
import unittest
from pathlib import Path


class InvalidSecondArgumentTests(unittest.TestCase):
    def test_cli_rejects_non_integer_second_operands(self):
        script = Path.cwd() / "gui_smoke_20261209_10" / "suma_enteros.py"
        self.assertTrue(script.is_file(), f"Falta el script esperado: {script}")

        for arguments in (("2", "abc"), ("-4", "2.5")):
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
