import ast
import sys
import unittest
from pathlib import Path


class StandardLibraryImportTests(unittest.TestCase):
    def test_source_is_valid_python_with_only_standard_library_imports(self):
        script = Path.cwd() / "gui_smoke_20261209_10" / "suma_enteros.py"
        self.assertTrue(script.is_file(), f"Falta el script esperado: {script}")
        source = script.read_text(encoding="utf-8")
        tree = ast.parse(source, filename=str(script))

        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    root_module = alias.name.split(".", 1)[0]
                    with self.subTest(import_name=alias.name):
                        self.assertIn(root_module, sys.stdlib_module_names)
            elif isinstance(node, ast.ImportFrom):
                with self.subTest(import_module=node.module, import_level=node.level):
                    self.assertEqual(node.level, 0, "No se permiten imports relativos")
                    self.assertIsNotNone(node.module)
                    if node.module is not None:
                        root_module = node.module.split(".", 1)[0]
                        self.assertIn(root_module, sys.stdlib_module_names)


if __name__ == "__main__":
    unittest.main()
