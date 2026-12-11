import subprocess
import sys
import unittest
from pathlib import Path


class TestFinalIntegrationHolaYSumaCli(unittest.TestCase):
    def test_final_integration_hola_y_suma_cli(self) -> None:
        root = Path.cwd()
        hola_script = root / "gui_runners_20261211_18" / "hola_mundo.py"
        suma_script = root / "gui_runners_20261211_18" / "suma_enteros.py"

        self.assertTrue(hola_script.exists(), f"No existe el script esperado: {hola_script}")
        self.assertTrue(suma_script.exists(), f"No existe el script esperado: {suma_script}")

        hola_result = subprocess.run(
            [sys.executable, str(hola_script)],
            capture_output=True,
            text=False,
            cwd=root,
            check=False,
        )

        self.assertEqual(hola_result.returncode, 0)
        self.assertEqual(hola_result.stdout, b"Hola mundo\n")
        self.assertEqual(hola_result.stderr, b"")

        suma_result = subprocess.run(
            [sys.executable, str(suma_script), "2", "3"],
            capture_output=True,
            text=False,
            cwd=root,
            check=False,
        )

        self.assertEqual(suma_result.returncode, 0)
        self.assertEqual(suma_result.stdout, b"5\n")
        self.assertEqual(suma_result.stderr, b"")


if __name__ == "__main__":
    unittest.main()
