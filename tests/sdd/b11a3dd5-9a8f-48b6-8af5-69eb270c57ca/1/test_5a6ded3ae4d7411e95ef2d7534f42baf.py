import ast
import sys
import unittest
from pathlib import Path


class SumaStandardLibraryImportsTests(unittest.TestCase):
    def test_imports_are_only_from_standard_library(self):
        script = Path.cwd() / "gui_smoke_20261209_11" / "suma_enteros.py"
        self.assertTrue(script.is_file(), f"Falta el script esperado: {script}")
        tree = ast.parse(script.read_text(encoding="utf-8"), filename=str(script))
        stdlib_roots = sys.stdlib_module_names

        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    with self.subTest(import_name=alias.name):
                        self.assertIn(alias.name.split(".")[0], stdlib_roots)
            elif isinstance(node, ast.ImportFrom):
                with self.subTest(import_module=node.module, import_level=node.level):
                    self.assertEqual(node.level, 0, "No se permiten imports relativos")
                    self.assertIsNotNone(node.module, "El módulo importado debe estar indicado")
                    if node.module is not None:
                        self.assertIn(node.module.split(".")[0], stdlib_roots)


if __name__ == "__main__":
    unittest.main()
