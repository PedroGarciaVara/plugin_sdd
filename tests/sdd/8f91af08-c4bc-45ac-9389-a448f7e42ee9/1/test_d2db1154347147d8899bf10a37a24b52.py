import subprocess
import sys
import unittest
from pathlib import Path


class HolaMundoOutputTest(unittest.TestCase):
    def test_exact_cli_output(self):
        workspace = Path.cwd()
        relative_script = Path("gui_smoke_20261209_11/hola_mundo.py")
        script = workspace / relative_script
        self.assertTrue(script.is_file(), f"Required script is missing: {script}")

        result = subprocess.run(
            [sys.executable, str(relative_script)],
            cwd=workspace,
            input=b"",
            capture_output=True,
            timeout=10,
            check=False,
        )

        with self.subTest(field="stdout"):
            self.assertEqual(result.stdout, b"Hola mundo\n")
        with self.subTest(field="stderr"):
            self.assertEqual(result.stderr, b"")
        with self.subTest(field="returncode"):
            self.assertEqual(result.returncode, 0)


if __name__ == "__main__":
    unittest.main()
