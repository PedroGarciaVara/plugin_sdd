#!/usr/bin/env python3
import sys


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv

    if len(args) != 2:
        sys.stderr.write("Error: se requieren exactamente dos enteros.\n")
        return 1

    try:
        left = int(args[0])
        right = int(args[1])
    except ValueError:
        sys.stderr.write("Error: ambos argumentos deben ser enteros.\n")
        return 1

    sys.stdout.write(f"{left + right}\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
