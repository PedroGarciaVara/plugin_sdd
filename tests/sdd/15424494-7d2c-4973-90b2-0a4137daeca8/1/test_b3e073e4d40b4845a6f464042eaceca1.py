import subprocess
import sys
from pathlib import Path
import unittest


class TestIntegracionLigeraFinalAC8(unittest.TestCase):
    def test_ac8_check_final_unico_hola_y_suma_2_mas_3(self):
        root = Path.cwd()

        hola_script = root / "gui_runners_20261211_20" / "hola_mundo.py"
        suma_script = root / "gui_runners_20261211_20" / "suma_enteros.py"

        self.assertTrue(
            hola_script.is_file(),
            msg=f"No existe el script esperado: {hola_script}",
        )
        self.assertTrue(
            suma_script.is_file(),
            msg=f"No existe el script esperado: {suma_script}",
        )

        # Comprobacion 1: saludo exacto
        hola = subprocess.run(
            [sys.executable, str(hola_script)],
            capture_output=True,
            text=True,
            cwd=root,
        )
        self.assertEqual(
            hola.returncode,
            0,
            msg=f"hola_mundo exit code inesperado: {hola.returncode}; stderr={hola.stderr!r}",
        )
        self.assertEqual(
            hola.stdout,
            "Hola mundo\n",
            msg=f"hola_mundo stdout no exacto: {hola.stdout!r}",
        )
        self.assertEqual(
            hola.stderr,
            "",
            msg=f"hola_mundo stderr debe quedar vacio y fue: {hola.stderr!r}",
        )

        # Comprobacion 2: suma 2 + 3 = 5
        suma = subprocess.run(
            [sys.executable, str(suma_script), "2", "3"],
            capture_output=True,
            text=True,
            cwd=root,
        )
        self.assertEqual(
            suma.returncode,
            0,
            msg=f"suma_enteros exit code inesperado: {suma.returncode}; stderr={suma.stderr!r}",
        )
        self.assertEqual(
            suma.stdout,
            "5\n",
            msg=f"suma_enteros stdout no exacto: {suma.stdout!r}",
        )
        self.assertEqual(
            suma.stderr,
            "",
            msg=f"suma_enteros stderr debe quedar vacio y fue: {suma.stderr!r}",
        )


if __name__ == "__main__":
    unittest.main()
