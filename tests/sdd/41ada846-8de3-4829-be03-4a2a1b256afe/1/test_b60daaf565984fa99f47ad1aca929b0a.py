import unittest
from pathlib import Path


class TestFinalCliCardinalidadExacta(unittest.TestCase):
    def test_cardinalidad_global_scripts_cli(self) -> None:
        base_dir = Path.cwd() / "cli_tools_req_023"
        self.assertTrue(
            base_dir.exists(),
            f"No existe el directorio esperado: {base_dir}",
        )

        py_files = sorted(p.name for p in base_dir.glob("*.py"))
        expected = {"hola_mundo.py", "suma_enteros.py"}

        self.assertEqual(
            len(py_files),
            2,
            f"El numero total de scripts Python debe ser 2 y fue {len(py_files)}: {py_files}",
        )
        self.assertEqual(
            set(py_files),
            expected,
            "El conjunto de scripts Python no coincide exactamente con el esperado. "
            f"Encontrados: {py_files}",
        )


if __name__ == "__main__":
    unittest.main()
