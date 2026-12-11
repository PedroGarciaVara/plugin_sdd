import subprocess
import sys
import unittest
from pathlib import Path


class TestHolaMundoCliExactOutputTask(unittest.TestCase):
    def test_hola_mundo_cli_exact_output_task(self) -> None:
        root = Path.cwd()
        script = root / "gui_runners_20261211_18" / "hola_mundo.py"

        self.assertTrue(script.exists(), f"No existe el script esperado: {script}")

        result = subprocess.run(
            [sys.executable, str(script)],
            capture_output=True,
            text=False,
            cwd=root,
            check=False,
        )

        self.assertEqual(result.returncode, 0)
        self.assertEqual(result.stdout, b"Hola mundo\n")
        self.assertEqual(result.stderr, b"")


if __name__ == "__main__":
    unittest.main()
