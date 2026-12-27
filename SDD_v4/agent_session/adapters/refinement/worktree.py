"""Strict validation for SDD requirement worktrees."""

import re
import subprocess
from pathlib import Path
from uuid import UUID


def validate_worktree(project_path, requirement_id, branch, candidate):
    root = Path(project_path).resolve(strict=True)
    if not isinstance(requirement_id, str) or not re.fullmatch(
        r"[A-Za-z0-9_-]+", requirement_id
    ):
        raise ValueError("Invalid requirement id")
    match = re.fullmatch(
        re.escape(requirement_id) + r"-([0-9a-fA-F-]{36})", Path(candidate).name
    )
    if not match:
        raise ValueError("Invalid worktree path")
    try:
        UUID(match.group(1))
    except ValueError as exc:
        raise ValueError("Invalid worktree id") from exc
    expected = root / ".sdd-worktrees" / Path(candidate).name
    raw = Path(candidate).absolute()
    if raw != expected or raw.resolve(strict=True) != expected:
        raise ValueError("Worktree path mismatch")
    if not isinstance(branch, str) or branch != "sdd-" + Path(candidate).name:
        raise ValueError("Invalid worktree branch")

    def git(*args):
        return subprocess.check_output(
            ["git", *args], cwd=root, text=True, stderr=subprocess.DEVNULL
        ).strip()

    entries = git("worktree", "list", "--porcelain").split("\n\n")
    if not any(
        f"worktree {expected}" in e.splitlines()
        and f"branch refs/heads/{branch}" in e.splitlines()
        for e in entries
    ):
        raise ValueError("Unregistered worktree")
    common = Path(git("-C", str(expected), "rev-parse", "--git-common-dir"))
    root_common = Path(git("rev-parse", "--git-common-dir"))
    if not common.is_absolute():
        common = (expected / common).resolve()
    if not root_common.is_absolute():
        root_common = (root / root_common).resolve()
    if common.resolve() != root_common.resolve():
        raise ValueError("Worktree belongs to another repository")
    return str(expected)
