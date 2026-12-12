import subprocess
import sys
import unittest
from pathlib import Path


class TestSumaEnterosCLI(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.repo_root = Path.cwd()
        cls.script_path = cls.repo_root / "gui_runners_20261211_20" / "suma_enteros.py"

    def run_cli(self, args):
        cmd = [sys.executable, str(self.script_path), *args]
        return subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            cwd=self.repo_root,
            check=False,
        )

    def assert_valid_case(self, args, expected_stdout):
        result = self.run_cli(args)
        self.assertEqual(result.returncode, 0, msg=f"args={args} rc={result.returncode} stderr={result.stderr!r}")
        self.assertEqual(result.stdout, expected_stdout, msg=f"args={args} stdout={result.stdout!r}")
        self.assertEqual(result.stderr, "", msg=f"args={args} stderr={result.stderr!r}")

    def assert_invalid_case(self, args):
        result = self.run_cli(args)
        self.assertNotEqual(result.returncode, 0, msg=f"args={args} unexpectedly succeeded")
        self.assertTrue(result.stderr.strip(), msg=f"args={args} stderr should contain diagnostics")

    def test_ac2_valid_positive_cases(self):
        cases = [
            (["2", "3"], "5\n"),
            (["17", "29"], "46\n"),
        ]
        for args, expected_stdout in cases:
            with self.subTest(args=args):
                self.assert_valid_case(args, expected_stdout)

    def test_ac3_zero_identity_cases(self):
        cases = [
            (["0", "0"], "0\n"),
            (["0", "9"], "9\n"),
            (["9", "0"], "9\n"),
        ]
        for args, expected_stdout in cases:
            with self.subTest(args=args):
                self.assert_valid_case(args, expected_stdout)

    def test_ac4_mixed_sign_and_negative_cases(self):
        cases = [
            (["-4", "-9"], "-13\n"),
            (["-7", "12"], "5\n"),
            (["12", "-7"], "5\n"),
            (["7", "-7"], "0\n"),
            (["-7", "7"], "0\n"),
        ]
        for args, expected_stdout in cases:
            with self.subTest(args=args):
                self.assert_valid_case(args, expected_stdout)

    def test_ac5_magnitude_above_64_bits(self):
        cases = [
            (["9223372036854775808", "1"], "9223372036854775809\n"),
            (["-9223372036854775809", "1"], "-9223372036854775808\n"),
        ]
        for args, expected_stdout in cases:
            with self.subTest(args=args):
                self.assert_valid_case(args, expected_stdout)

    def test_ac6_invalid_arity(self):
        cases = [
            [],
            ["7"],
            ["1", "2", "3"],
        ]
        for args in cases:
            with self.subTest(args=args):
                self.assert_invalid_case(args)

    def test_ac7_non_integer_operands_any_position(self):
        cases = [
            ["x", "3"],
            ["3", "x"],
            ["1.5", "3"],
            ["3", "1.5"],
        ]
        for args in cases:
            with self.subTest(args=args):
                self.assert_invalid_case(args)


if __name__ == "__main__":
    unittest.main()
