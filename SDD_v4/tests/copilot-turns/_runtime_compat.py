"""Compatibility loader for Python callers that still use the historical path."""

from pathlib import Path


def load(name, namespace):
    root = Path(__file__).resolve().parents[2] / "packages/backend/src/agents/adapters/refinement"
    path = root / f"{name}.py"
    exec(compile(path.read_bytes(), str(path), "exec"), namespace)
