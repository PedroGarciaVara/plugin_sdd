#!/usr/bin/env python3

import sys


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv

    if len(args) != 2:
        sys.stderr.write("Uso: suma_enteros.py <entero1> <entero2>\n")
        return 2

    try:
        operando_1 = int(args[0])
        operando_2 = int(args[1])
    except ValueError:
        sys.stderr.write("Error: ambos operandos deben ser enteros validos.\n")
        return 2

    sys.stdout.write(str(operando_1 + operando_2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
