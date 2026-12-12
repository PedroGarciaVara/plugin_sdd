import unittest
from pathlib import Path


class TestCliHolaCardinalidadPropia(unittest.TestCase):
    def test_existe_hola_mundo_y_no_hay_otro_hola(self) -> None:
        base_dir = Path.cwd() / "cli_tools_req_023"
        self.assertTrue(
            base_dir.exists(),
            f"No existe el directorio esperado: {base_dir}",
        )

        hola_script = base_dir / "hola_mundo.py"
        self.assertTrue(
            hola_script.exists(),
            f"No existe el script esperado: {hola_script}",
        )

        hola_like = sorted(p.name for p in base_dir.glob("hola*.py"))
        self.assertEqual(
            hola_like,
            ["hola_mundo.py"],
            "Se encontraron utilidades de saludo adicionales o falta hola_mundo.py: "
            f"{hola_like}",
        )


if __name__ == "__main__":
    unittest.main()
