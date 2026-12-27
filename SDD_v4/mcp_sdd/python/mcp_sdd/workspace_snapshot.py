"""Same regular-file manifest as the host broker (workspaceSnapshot.ts)."""

import hashlib
import json
import os
from pathlib import Path


def normalize_snapshot_paths(paths=None):
    paths = [] if paths is None else paths
    if not isinstance(paths, list) or len(paths) > 100:
        raise ValueError("Invalid snapshot paths")
    for path in paths:
        if (
            not isinstance(path, str)
            or not path
            or len(path) > 512
            or any(c in path for c in "\\\0\r\n")
            or any(part in {"", ".", "..", ".git"} for part in path.split("/"))
        ):
            raise ValueError("Snapshot paths must be relative without traversal")
    if any(
        a == b or a.startswith(b + "/")
        for i, a in enumerate(paths)
        for j, b in enumerate(paths)
        if i != j
    ):
        raise ValueError("Snapshot paths overlap")
    return sorted(paths)


def workspace_digest(root: str, snapshot_paths=None) -> str:
    scope = normalize_snapshot_paths(snapshot_paths)
    entries = []
    total = 0

    def visit(directory: Path, relative: str):
        nonlocal total
        for path in sorted(directory.iterdir(), key=lambda p: p.name.encode("utf-8")):
            if path.name == ".git":
                continue
            name = f"{relative}/{path.name}" if relative else path.name
            if scope and not any(
                name == p or name.startswith(p + "/") or p.startswith(name + "/") for p in scope
            ):
                continue
            before = path.lstat()
            if path.is_symlink():
                raise ValueError("Symlinks are forbidden in workspace snapshots")
            if path.is_dir():
                visit(path, name)
            elif path.is_file():
                total += before.st_size
                if total > 256 * 1024 * 1024 or len(entries) >= 20000:
                    raise ValueError("Workspace snapshot quota exceeded")
                fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
                with os.fdopen(fd, "rb") as handle:
                    start = os.fstat(handle.fileno())
                    data = handle.read()
                    end = os.fstat(handle.fileno())
                    if (
                        start.st_ino != before.st_ino
                        or start.st_dev != before.st_dev
                        or start.st_mtime_ns != end.st_mtime_ns
                        or start.st_ctime_ns != end.st_ctime_ns
                        or start.st_size != end.st_size
                    ):
                        raise ValueError("Workspace changed during snapshot")
                entries.append(
                    {
                        "path": name,
                        "mode": before.st_mode & 0o777,
                        "sha256": hashlib.sha256(data).hexdigest(),
                    }
                )
            else:
                raise ValueError("Special files are forbidden in workspace snapshots")

    visit(Path(root).resolve(strict=True), "")
    raw = json.dumps(entries, ensure_ascii=False, separators=(",", ":")).encode()
    return hashlib.sha256(raw).hexdigest()
