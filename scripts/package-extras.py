#!/usr/bin/env python3
"""打包官网可下载的 Agent Skill 与浏览器扩展 zip 到 apps/landing/downloads/。"""

from __future__ import annotations

import os
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "apps" / "landing" / "downloads"

PACKAGES = [
    (
        "steplens-tutorial",
        ROOT / "skills" / "steplens-tutorial",
        OUT_DIR / "steplens-skill.zip",
    ),
    (
        "steplens-browser-extension",
        ROOT / "apps" / "browser-extension",
        OUT_DIR / "steplens-browser-extension.zip",
    ),
]

SKIP_DIRS = {"__pycache__", ".git", "node_modules"}
SKIP_FILES = {".DS_Store", "Thumbs.db"}
FIXED_TIME = (2026, 1, 1, 0, 0, 0)


def add_tree(zf: zipfile.ZipFile, src: Path, prefix: str) -> None:
    for path in sorted(src.rglob("*")):
        rel = path.relative_to(src)
        if any(part in SKIP_DIRS for part in rel.parts):
            continue
        if path.is_dir() or path.name in SKIP_FILES:
            continue
        arcname = f"{prefix}/{rel.as_posix()}"
        info = zipfile.ZipInfo(arcname, date_time=FIXED_TIME)
        info.compress_type = zipfile.ZIP_DEFLATED
        info.external_attr = 0o644 << 16
        zf.writestr(info, path.read_bytes())


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for prefix, src, dest in PACKAGES:
        if not src.is_dir():
            raise SystemExit(f"找不到源码目录：{src}")
        with zipfile.ZipFile(dest, "w") as zf:
            add_tree(zf, src, prefix)
        print(f"已生成 {dest.relative_to(ROOT)}（{dest.stat().st_size} bytes）")


if __name__ == "__main__":
    main()
