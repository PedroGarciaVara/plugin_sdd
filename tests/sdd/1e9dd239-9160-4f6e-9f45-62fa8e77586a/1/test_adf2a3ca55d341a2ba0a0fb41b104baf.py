import ast
import sys
import unittest
from pathlib import Path


SCRIPT = Path.cwd() / "gui_smoke_20261209_10" / "hola_mundo.py"


class HolaMundoStandardLibraryImportsTest(unittest.TestCase):
    def test_source_is_valid_and_imports_only_standard_library_modules(self):
        self.assertTrue(SCRIPT.is_file(), f"Falta el script esperado: {SCRIPT}")
        source = SCRIPT.read_text(encoding="utf-8")
        parsed = ast.parse(source, filename=str(SCRIPT))
        imports = [
            node
            for node in ast.walk(parsed)
            if isinstance(node, (ast.Import, ast.ImportFrom))
        ]

        self.assertTrue(
            hasattr(sys, "stdlib_module_names"),
            "La versión de Python debe exponer sys.stdlib_module_names",
        )
        standard_library = sys.stdlib_module_names

        for node in imports:
            with self.subTest(line=node.lineno, import_node=ast.dump(node)):
                if isinstance(node, ast.Import):
                    for alias in node.names:
                        with self.subTest(module=alias.name):
                            root_module = alias.name.split(".", 1)[0]
                            self.assertIn(root_module, standard_library)
                else:
                    self.assertEqual(node.level, 0, "No se permiten imports relativos")
                    self.assertIsNotNone(node.module, "El import debe nombrar un módulo")
                    if node.module is not None:
                        root_module = node.module.split(".", 1)[0]
                        self.assertIn(root_module, standard_library)


if __name__ == "__main__":
    unittest.main()
