import subprocess
import sys
import unittest
from pathlib import Path


class TestSumaEnterosCLI(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.script_path = Path.cwd() / "gui_runners_20261211_19" / "suma_enteros.py"

    def run_cli(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, str(self.script_path), *args],
            capture_output=True,
            text=True,
            check=False,
        )

    def test_script_exists(self) -> None:
        self.assertTrue(
            self.script_path.is_file(),
            f"No existe el script objetivo: {self.script_path}",
        )

    def test_valid_sum_cases_and_large_integers(self) -> None:
        cases = [
            (("2", "3"), "5\n"),
            (("17", "29"), "46\n"),
            (("0", "0"), "0\n"),
            (("0", "9"), "9\n"),
            (("9", "0"), "9\n"),
            (("-4", "-9"), "-13\n"),
            (("-7", "12"), "5\n"),
            (("12", "-7"), "5\n"),
            (("18446744073709551616", "1"), "18446744073709551617\n"),
            (("-18446744073709551616", "-1"), "-18446744073709551617\n"),
        ]

        for args, expected_stdout in cases:
            with self.subTest(args=args):
                result = self.run_cli(*args)
                self.assertEqual(result.returncode, 0)
                self.assertEqual(result.stdout, expected_stdout)
                self.assertEqual(result.stderr, "")

    def test_zero_identity_property_explicit(self) -> None:
        result_0_plus_x = self.run_cli("0", "9")
        result_x_plus_0 = self.run_cli("9", "0")
        result_0_plus_0 = self.run_cli("0", "0")

        self.assertEqual(result_0_plus_x.returncode, 0)
        self.assertEqual(result_0_plus_x.stdout, "9\n")
        self.assertEqual(result_0_plus_x.stderr, "")

        self.assertEqual(result_x_plus_0.returncode, 0)
        self.assertEqual(result_x_plus_0.stdout, "9\n")
        self.assertEqual(result_x_plus_0.stderr, "")

        self.assertEqual(result_0_plus_0.returncode, 0)
        self.assertEqual(result_0_plus_0.stdout, "0\n")
        self.assertEqual(result_0_plus_0.stderr, "")

        self.assertEqual(result_0_plus_x.stdout, result_x_plus_0.stdout)
        self.assertNotEqual(result_0_plus_x.stdout, result_0_plus_0.stdout)

    def test_invalid_arity_cases(self) -> None:
        cases = [
            tuple(),
            ("7",),
            ("1", "2", "3"),
        ]

        for args in cases:
            with self.subTest(args=args):
                result = self.run_cli(*args)
                self.assertNotEqual(result.returncode, 0)
                self.assertNotEqual(result.stderr, "")

    def test_invalid_integer_parsing_cases(self) -> None:
        cases = [
            ("x", "2"),
            ("2", "y"),
        ]

        for args in cases:
            with self.subTest(args=args):
                result = self.run_cli(*args)
                self.assertNotEqual(result.returncode, 0)
                self.assertNotEqual(result.stderr, "")


if __name__ == "__main__":
    unittest.main()
