import subprocess
import sys
import unittest
from pathlib import Path


class SumaInvalidNonintegerTests(unittest.TestCase):
    def test_noninteger_in_each_operand_position_is_diagnosed(self):
        root = Path.cwd()
        script = root / "gui_smoke_20261209_11" / "suma_enteros.py"
        self.assertTrue(script.is_file(), f"Falta el script esperado: {script}")

        for argv in (("x", "2"), ("2", "x")):
            with self.subTest(argv=argv):
                result = subprocess.run(
                    [sys.executable, str(script), *argv],
                    cwd=root,
                    input=b"",
                    capture_output=True,
                    timeout=10,
                )
                self.assertEqual(result.stdout, b"")
                self.assertGreater(len(result.stderr), 0)
                self.assertNotEqual(result.returncode, 0)


if __name__ == "__main__":
    unittest.main()
