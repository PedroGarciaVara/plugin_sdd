import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


SCRIPT = Path.cwd() / "gui_smoke_20261209_10" / "hola_mundo.py"


class HolaMundoIsolatedExecutionTest(unittest.TestCase):
    def test_cli_runs_from_directory_containing_only_this_script(self):
        self.assertTrue(SCRIPT.is_file(), f"Falta el script esperado: {SCRIPT}")

        with tempfile.TemporaryDirectory() as temporary_directory:
            isolated_directory = Path(temporary_directory)
            isolated_script = isolated_directory / "hola_mundo.py"
            shutil.copy2(SCRIPT, isolated_script)

            self.assertTrue(isolated_script.is_file())
            self.assertFalse(isolated_directory.joinpath("suma_enteros.py").exists())
            self.assertEqual(
                {entry.name for entry in isolated_directory.iterdir()},
                {"hola_mundo.py"},
            )

            result = subprocess.run(
                [sys.executable, str(isolated_script)],
                cwd=isolated_directory,
                capture_output=True,
                timeout=10,
                check=False,
            )

        self.assertEqual(result.returncode, 0)
        self.assertEqual(result.stdout, b"Hola mundo\n")
        self.assertEqual(result.stderr, b"")


if __name__ == "__main__":
    unittest.main()
