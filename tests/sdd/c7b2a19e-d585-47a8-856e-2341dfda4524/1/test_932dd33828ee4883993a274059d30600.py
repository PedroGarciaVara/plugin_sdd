import subprocess
import sys
import unittest
from pathlib import Path


class TestHolaMundoTaskStage(unittest.TestCase):
    def _run_hola_mundo(self) -> subprocess.CompletedProcess[str]:
        script_path = Path.cwd() / "gui_runners_20261211_19" / "hola_mundo.py"
        self.assertTrue(script_path.is_file(), f"No existe el script esperado: {script_path}")
        return subprocess.run(
            [sys.executable, str(script_path)],
            capture_output=True,
            text=True,
            cwd=Path.cwd(),
        )

    def test_hola_mundo_sin_argumentos_stdout_stderr_y_exit_code(self) -> None:
        result = self._run_hola_mundo()
        self.assertEqual(result.stdout, "Hola mundo\n")
        self.assertEqual(result.stderr, "")
        self.assertEqual(result.returncode, 0)


if __name__ == "__main__":
    unittest.main()
