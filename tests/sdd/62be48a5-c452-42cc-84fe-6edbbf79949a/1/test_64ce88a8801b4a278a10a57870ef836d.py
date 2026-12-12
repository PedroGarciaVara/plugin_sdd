import re
import subprocess
import sys
import unittest
from pathlib import Path


class TestSumaEnterosErroresAridadYTipos(unittest.TestCase):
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

    def test_falla_explicita_en_aridad_y_operandos_no_enteros(self) -> None:
        self.assertTrue(
            self.script.exists(),
            f"No existe el script esperado: {self.script}",
        )

        invalid_cases = [
            tuple(),
            ("7",),
            ("1", "2", "3"),
            ("abc", "3"),
            ("1.5", "2"),
            ("3", "xyz"),
            ("2", "4.2"),
        ]

        keyword_pattern = re.compile(r"(error|uso|inval|invalid|entero|argument)", re.IGNORECASE)

        for args in invalid_cases:
            with self.subTest(args=args):
                cp = self.run_cli(*args)
                self.assertNotEqual(
                    cp.returncode,
                    0,
                    msg=f"Se esperaba fallo para args={args}, pero retorno 0 con stdout={cp.stdout!r}",
                )

                combined = (cp.stdout + "\n" + cp.stderr).strip()
                self.assertTrue(
                    combined,
                    msg=f"Se esperaba mensaje legible no vacio para args={args}",
                )
                self.assertRegex(
                    combined,
                    keyword_pattern,
                    msg=(
                        "Se esperaba mensaje de uso/error/entrada invalida para "
                        f"args={args}. Mensaje recibido: {combined!r}"
                    ),
                )


if __name__ == "__main__":
    unittest.main()
