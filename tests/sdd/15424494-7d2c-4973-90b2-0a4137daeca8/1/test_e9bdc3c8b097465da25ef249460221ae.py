import subprocess
import sys
from pathlib import Path
import unittest


class TestHolaMundoTaskStage(unittest.TestCase):
    def test_ac1_stdout_stderr_exit_code_exactos(self):
        root = Path.cwd()
        script = root / "gui_runners_20261211_20" / "hola_mundo.py"

        self.assertTrue(
            script.is_file(),
            msg=f"No existe el script esperado: {script}",
        )

        result = subprocess.run(
            [sys.executable, str(script)],
            capture_output=True,
            text=True,
            cwd=root,
        )

        self.assertEqual(
            result.returncode,
            0,
            msg=f"Exit code inesperado: {result.returncode}; stderr={result.stderr!r}",
        )
        self.assertEqual(
            result.stdout,
            "Hola mundo\n",
            msg=f"stdout no exacto: {result.stdout!r}",
        )
        self.assertEqual(
            result.stderr,
            "",
            msg=f"stderr debe quedar vacio y fue: {result.stderr!r}",
        )


if __name__ == "__main__":
    unittest.main()
