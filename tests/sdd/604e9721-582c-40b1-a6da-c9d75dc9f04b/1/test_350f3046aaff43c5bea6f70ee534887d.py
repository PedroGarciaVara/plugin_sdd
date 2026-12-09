import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


class IsolatedCliTests(unittest.TestCase):
    def test_cli_works_when_only_sum_script_is_present(self):
        source = Path.cwd() / "gui_smoke_20261209_10" / "suma_enteros.py"
        self.assertTrue(source.is_file(), f"Falta el script esperado: {source}")

        with tempfile.TemporaryDirectory() as temporary_directory:
            isolated_directory = Path(temporary_directory)
            isolated_script = isolated_directory / "suma_enteros.py"
            shutil.copyfile(source, isolated_script)
            self.assertTrue(isolated_script.is_file())
            self.assertFalse((isolated_directory / "hola_mundo.py").exists())

            result = subprocess.run(
                [sys.executable, str(isolated_script), "19", "23"],
                cwd=isolated_directory,
                capture_output=True,
                timeout=10,
            )
            self.assertEqual(result.returncode, 0)
            self.assertEqual(result.stdout, b"42\n")
            self.assertEqual(result.stderr, b"")


if __name__ == "__main__":
    unittest.main()
