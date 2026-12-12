import subprocess
import sys
import unittest
from pathlib import Path


class TestCliHolaStdoutExit(unittest.TestCase):
    def test_hola_mundo_stdout_y_exit_code(self) -> None:
        script_path = Path.cwd() / "cli_tools_req_023" / "hola_mundo.py"
        self.assertTrue(
            script_path.exists(),
            f"No existe el script esperado: {script_path}",
        )

        result = subprocess.run(
            [sys.executable, str(script_path)],
            capture_output=True,
            text=True,
            cwd=Path.cwd(),
            check=False,
        )

        stdout_raw = result.stdout
        stderr_raw = result.stderr

        if stdout_raw.endswith("\r\n"):
            stdout_normalized = stdout_raw[:-2]
        elif stdout_raw.endswith("\n") or stdout_raw.endswith("\r"):
            stdout_normalized = stdout_raw[:-1]
        else:
            stdout_normalized = stdout_raw

        self.assertEqual(
            stdout_normalized,
            "Hola mundo",
            f"stdout inesperado (normalizado): {stdout_normalized!r}; raw: {stdout_raw!r}",
        )
        self.assertIn(
            stdout_raw,
            {"Hola mundo", "Hola mundo\n", "Hola mundo\r\n"},
            f"stdout contiene bytes extra no permitidos: {stdout_raw!r}",
        )
        self.assertEqual(
            stderr_raw,
            "",
            f"stderr debe estar vacio y no contener errores: {stderr_raw!r}",
        )
        self.assertEqual(
            result.returncode,
            0,
            f"El codigo de salida debe ser 0 y fue {result.returncode}",
        )


if __name__ == "__main__":
    unittest.main()
