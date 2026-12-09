import subprocess
import sys
import unittest
from pathlib import Path


SCRIPT = Path.cwd() / "gui_smoke_20261209_10" / "hola_mundo.py"


class HolaMundoExactOutputTest(unittest.TestCase):
    def test_cli_emits_exact_output_and_success_status(self):
        self.assertTrue(SCRIPT.is_file(), f"Falta el script esperado: {SCRIPT}")

        result = subprocess.run(
            [sys.executable, str(SCRIPT)],
            capture_output=True,
            timeout=10,
            check=False,
        )

        self.assertEqual(result.returncode, 0)
        self.assertEqual(result.stdout, b"Hola mundo\n")
        self.assertEqual(result.stderr, b"")


if __name__ == "__main__":
    unittest.main()
