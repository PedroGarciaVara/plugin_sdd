#!/usr/bin/env python3
from __future__ import annotations

import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKILL_DIR = ROOT / 'skills' / 'skill-optimizer'
DIST = ROOT / 'dist'
OUT = DIST / 'skill-optimizer.zip'


def main() -> None:
    if not (SKILL_DIR / 'SKILL.md').exists():
        raise SystemExit(f'Missing {SKILL_DIR / "SKILL.md"}')
    DIST.mkdir(exist_ok=True)
    with zipfile.ZipFile(OUT, 'w', zipfile.ZIP_DEFLATED) as zf:
        for path in sorted(SKILL_DIR.rglob('*')):
            if path.is_file():
                arcname = Path('skill-optimizer') / path.relative_to(SKILL_DIR)
                zf.write(path, arcname.as_posix())
    print(f'Wrote {OUT}')


if __name__ == '__main__':
    main()
