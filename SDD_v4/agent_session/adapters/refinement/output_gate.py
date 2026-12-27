"""Host static check before the existing project test and release gates."""

import ast
import sys
from pathlib import Path

root = Path.cwd()
if not sys.argv[1:]:
    raise SystemExit("Missing outputs")
for name in sys.argv[1:]:
    path = root / name
    if (
        not path.resolve().is_relative_to(root)
        or path.is_symlink()
        or not path.is_file()
        or not path.stat().st_size
    ):
        raise SystemExit(f"Missing or invalid output: {name}")
    if path.suffix == ".py":
        ast.parse(path.read_bytes(), filename=name)
