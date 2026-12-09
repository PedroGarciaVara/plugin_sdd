import ast
from pathlib import Path
import subprocess
import sys
import unittest


WORKSPACE = Path.cwd()
SCRIPT = WORKSPACE / "gui_runners_20261209_15" / "suma_enteros.py"


class SumaEnterosCliTests(unittest.TestCase):
    def require_script(self):
        self.assertTrue(
            SCRIPT.is_file(),
            f"No existe el script CLI esperado: {SCRIPT}",
        )
        return SCRIPT

    def run_cli(self, arguments):
        return subprocess.run(
            [sys.executable, str(self.require_script()), *arguments],
            cwd=WORKSPACE,
            capture_output=True,
            timeout=10,
        )

    def test_valid_integer_sums(self):
        cases = (
            (("2", "3"), b"5\n"),
            (("17", "29"), b"46\n"),
            (("0", "0"), b"0\n"),
            (("0", "9"), b"9\n"),
            (("9", "0"), b"9\n"),
            (("-4", "-9"), b"-13\n"),
            (("-7", "12"), b"5\n"),
            (("12", "-7"), b"5\n"),
            (("18446744073709551616", "1"), b"18446744073709551617\n"),
        )
        for arguments, expected_stdout in cases:
            with self.subTest(arguments=arguments):
                result = self.run_cli(arguments)
                self.assertEqual(result.stdout, expected_stdout)
                self.assertEqual(result.stderr, b"")
                self.assertEqual(result.returncode, 0)

    def test_invalid_arity_and_non_integer_tokens(self):
        cases = (
            ("arity zero", ()),
            ("arity one", ("2",)),
            ("arity three", ("2", "3", "4")),
            ("non-integer first argument", ("no-es-entero", "2")),
            ("non-integer second argument", ("2", "no-es-entero")),
        )
        for case_name, arguments in cases:
            with self.subTest(case=case_name, arguments=arguments):
                result = self.run_cli(arguments)
                self.assertEqual(result.stdout, b"")
                self.assertNotEqual(result.stderr, b"")
                self.assertNotEqual(result.returncode, 0)

    def test_script_imports_only_standard_library_modules(self):
        script = self.require_script()
        source = script.read_text(encoding="utf-8")
        tree = ast.parse(source, filename=str(script))

        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for imported in node.names:
                    root_module = imported.name.split(".", 1)[0]
                    with self.subTest(import_statement=imported.name):
                        self.assertIn(root_module, sys.stdlib_module_names)
            elif isinstance(node, ast.ImportFrom):
                with self.subTest(import_statement=node.module, level=node.level):
                    self.assertEqual(node.level, 0)
                    self.assertIsNotNone(node.module)
                    root_module = node.module.split(".", 1)[0]
                    self.assertIn(root_module, sys.stdlib_module_names)


if __name__ == "__main__":
    unittest.main()
