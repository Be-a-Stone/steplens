#!/usr/bin/env python3
"""子集化落地页 / 文档站使用的中文字体。

用法：
    python scripts/subset-landing-font.py [--font <NotoSansSC-VF.ttf>]

默认读取 Windows 自带的 NotoSansSC-VF.ttf，按 apps/landing 页面与脚本中实际出现的
字符裁剪 wght 400-700 的可变字体，输出 assets/fonts/noto-sans-sc-subset.woff2。
页面文案增删中文后重新运行本脚本即可。
"""

import argparse
import os
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parent.parent
LANDING = ROOT / "apps" / "landing"
SOURCES = ["index.html", "main.js", "docs.html", "docs.js", "download-config.js"]
EXTRA = "，。、；：？！“”‘’（）【】《》〈〉—–…·「」『』～"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--font", default=r"C:\Windows\Fonts\NotoSansSC-VF.ttf")
    ap.add_argument("--out", default=str(LANDING / "assets" / "fonts" / "noto-sans-sc-subset.woff2"))
    args = ap.parse_args()

    chars = {chr(c) for c in range(0x20, 0x7F)}
    chars.update(EXTRA)
    for name in SOURCES:
        chars.update(open(LANDING / name, encoding="utf-8").read())
    text = "".join(sorted(c for c in chars if ord(c) >= 0x20))

    font = TTFont(args.font)
    if "fvar" in font:
        instantiateVariableFont(font, {"wght": (400, 700)}, inplace=True)
    tmp = str(Path(args.out).with_suffix(".tmp.ttf"))
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    font.save(tmp)

    subset.main(
        [
            tmp,
            "--flavor=woff2",
            "--output-file=" + args.out,
            "--layout-features=*",
            "--no-hinting",
            "--desubroutinize",
            "--text=" + text,
        ]
    )
    os.remove(tmp)
    print(f"chars={len(text)} -> {args.out} ({os.path.getsize(args.out)} bytes)")


if __name__ == "__main__":
    main()
