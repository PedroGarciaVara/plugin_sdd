import subprocess
import sys
import unittest
from pathlib import Path


class TestHolaMundoFinalIntegration(unittest.TestCase):
    def _run_script(self, relative_path: Path, *args: str) -> subprocess.CompletedProcess[str]:
        script_path = Path.cwd() / relative_path
        self.assertTrue(script_path.is_file(), f"No existe el script esperado: {script_path}")
        return subprocess.run(
            [sys.executable, str(script_path), *args],
            capture_output=True,
            text=True,
            cwd=Path.cwd(),
        )

    def test_final_integration_hola_mundo_y_suma_2_mas_3(self) -> None:
        hola_result = self._run_script(Path("gui_runners_20261211_19") / "hola_mundo.py")
        self.assertEqual(hola_result.stdout, "Hola mundo\n")
        self.assertEqual(hola_result.stderr, "")
        self.assertEqual(hola_result.returncode, 0)

        suma_result = self._run_script(
            Path("gui_runners_20261211_19") / "suma_enteros.py",
            "2",
            "3",
        )
        self.assertEqual(suma_result.stdout, "5\n")
        self.assertEqual(suma_result.stderr, "")
        self.assertEqual(suma_result.returncode, 0)


if __name__ == "__main__":
    unittest.main()
