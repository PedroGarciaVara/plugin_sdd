import sys


def main():
    arguments = sys.argv[1:]
    if len(arguments) != 2:
        print("Error: se requieren exactamente dos argumentos enteros.", file=sys.stderr)
        return 2

    try:
        first, second = map(int, arguments)
    except ValueError:
        print("Error: ambos argumentos deben ser enteros.", file=sys.stderr)
        return 2

    print(first + second)
    return 0


if __name__ == "__main__":
    sys.exit(main())
