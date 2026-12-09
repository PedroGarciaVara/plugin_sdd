import ast
import sys
import unittest
from pathlib import Path


class HolaMundoStdlibImportsTest(unittest.TestCase):
    def test_all_import_roots_are_standard_library(self):
        script = Path.cwd() / "gui_smoke_20261209_11/hola_mundo.py"
        self.assertTrue(script.is_file(), f"Required script is missing: {script}")

        tree = ast.parse(script.read_text(encoding="utf-8"), filename=str(script))
        for node_index, node in enumerate(ast.walk(tree)):
            if isinstance(node, ast.Import):
                for alias_index, alias in enumerate(node.names):
                    root_module = alias.name.split(".", 1)[0]
                    with self.subTest(
                        node_index=node_index,
                        alias_index=alias_index,
                        module=alias.name,
                    ):
                        self.assertIn(root_module, sys.stdlib_module_names)
            elif isinstance(node, ast.ImportFrom):
                with self.subTest(node_index=node_index, module=node.module):
                    self.assertEqual(node.level, 0, "Relative imports are not allowed")
                    self.assertIsNotNone(node.module, "Import must name a module")
                    if node.module is not None:
                        root_module = node.module.split(".", 1)[0]
                        self.assertIn(root_module, sys.stdlib_module_names)


if __name__ == "__main__":
    unittest.main()
