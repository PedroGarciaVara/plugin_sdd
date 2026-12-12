import subprocess
import sys
import unittest
from pathlib import Path


class TestSumaEnterosValidosYLimites(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.repo_root = Path.cwd()
        cls.script = cls.repo_root / "cli_tools_req_023" / "suma_enteros.py"

    def run_cli(self, *args: str) -> subprocess.CompletedProcess:
        return subprocess.run(
            [sys.executable, str(self.script), *args],
            capture_output=True,
            text=True,
            cwd=self.repo_root,
        )

    def test_suma_exacta_en_casos_validos_y_fuera_64_bits(self) -> None:
        self.assertTrue(
            self.script.exists(),
            f"No existe el script esperado: {self.script}",
        )

        cases = [
            ("2", "3", "5"),
            ("0", "7", "7"),
            ("9", "0", "9"),
            ("0", "0", "0"),
            ("0", "5", "5"),
            ("0", "-3", "-3"),
            ("7", "-7", "0"),
            ("-2", "5", "3"),
            ("-4", "-6", "-10"),
            ("8", "-3", "5"),
            ("18446744073709551616", "2", "18446744073709551618"),
            ("-18446744073709551616", "-5", "-18446744073709551621"),
        ]

        observed = {}
        for a, b, expected in cases:
            with self.subTest(a=a, b=b, expected=expected):
                cp = self.run_cli(a, b)
                self.assertEqual(
                    cp.returncode,
                    0,
                    msg=(
                        f"Exit code inesperado para ({a}, {b}). "
                        f"stdout={cp.stdout!r} stderr={cp.stderr!r}"
                    ),
                )
                self.assertEqual(
                    cp.stdout.strip(),
                    expected,
                    msg=(
                        f"Salida inesperada para ({a}, {b}). "
                        f"stdout={cp.stdout!r} stderr={cp.stderr!r}"
                    ),
                )
                observed[(a, b)] = cp.stdout.strip()

        self.assertNotEqual(
            observed[("0", "5")],
            observed[("0", "-3")],
            "La utilidad no debe devolver una salida constante cuando hay un operando cero.",
        )


if __name__ == "__main__":
    unittest.main()
