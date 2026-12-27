"""Compatibility loader for Python callers that still use the historical path."""

from pathlib import Path


def load(name, namespace):
    root = Path(__file__).resolve().parents[2] / "SDD_v4/agent_session/adapters/refinement"
    path = root / f"{name}.py"
    namespace["__file__"] = str(path)
    exec(compile(path.read_bytes(), str(path), "exec"), namespace)
