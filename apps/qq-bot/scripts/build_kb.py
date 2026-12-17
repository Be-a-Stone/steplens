#!/usr/bin/env python3
"""Build apps/qq-bot/knowledge.json from README.md and apps/landing/docs.js.

Usage: python3 apps/qq-bot/scripts/build_kb.py
The docs.js file contains a `const DOCS = { ... };` object literal. We extract
that literal and evaluate it with Node (`node -e`) when available; otherwise we
use a tiny JS-string-aware scanner to keep the object literal and parse it with
a minimal double-quoted/backtick string tokenizer converted to JSON.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
DOCS_JS = os.path.join(ROOT, "apps", "landing", "docs.js")
README = os.path.join(ROOT, "README.md")
OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "knowledge.json"))


def extract_docs_object(src: str) -> str:
    marker = "const DOCS = "
    idx = src.find(marker)
    if idx == -1:
        raise RuntimeError("const DOCS not found in docs.js")
    start = src.find("{", idx)
    if start == -1:
        raise RuntimeError("DOCS object start not found")
    depth = 0
    i = start
    in_str: str | None = None
    while i < len(src):
        ch = src[i]
        if in_str:
            if ch == "\\":
                i += 2
                continue
            if ch == in_str:
                in_str = None
        else:
            if ch in ('"', "'", "`"):
                in_str = ch
            elif ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    return src[start : i + 1]
        i += 1
    raise RuntimeError("unterminated DOCS object")


def eval_with_node(obj_text: str) -> dict:
    node = shutil.which("node")
    if not node:
        raise RuntimeError("node not found")
    script = "let DOCS;" + obj_text.replace("const DOCS", "DOCS", 1) + ";process.stdout.write(JSON.stringify(DOCS));"
    # The extracted text starts with `{`, so assign directly instead.
    script = f"const DOCS = {obj_text}; process.stdout.write(JSON.stringify(DOCS));"
    res = subprocess.run([node, "-e", script], capture_output=True, text=True, timeout=30)
    if res.returncode != 0:
        raise RuntimeError(f"node eval failed: {res.stderr[:500]}")
    return json.loads(res.stdout)


def js_to_json_like(obj_text: str) -> str:
    """Convert JS object literal with unquoted keys, single/double quotes and backtick strings to JSON.

    Simple state machine covering the docs.js subset: keys are identifiers,
    strings are double-quoted or backtick-quoted (no ${} interpolation inside
    DOCS html), arrays/objects with trailing commas are tolerated by json5-ish cleanup.
    """
    out: list[str] = []
    i = 0
    n = len(obj_text)
    while i < n:
        ch = obj_text[i]
        if ch in ('"', "'", "`"):
            quote = ch
            i += 1
            buf = []
            while i < n:
                c = obj_text[i]
                if c == "\\":
                    nxt = obj_text[i + 1] if i + 1 < n else ""
                    if nxt == "n":
                        buf.append("\n")
                    elif nxt == "t":
                        buf.append("\t")
                    elif nxt == "r":
                        buf.append("\r")
                    elif nxt == "u" and i + 5 < n:
                        buf.append("\\u" + obj_text[i + 2 : i + 6])
                        i += 5
                    else:
                        buf.append(nxt)
                    i += 2
                    continue
                if c == quote:
                    i += 1
                    break
                buf.append(c)
                i += 1
            s = "".join(buf)
            out.append(json.dumps(s, ensure_ascii=False))
            continue
        out.append(ch)
        i += 1
    text = "".join(out)
    # Quote unquoted object keys: { key: or , key:
    text = re.sub(r'([{,]\s*)([A-Za-z_][A-Za-z0-9_]*)(\s*):', lambda m: f'{m.group(1)}"{m.group(2)}"{m.group(3)}:', text)
    # Remove trailing commas before ] or }
    text = re.sub(r",(\s*[}\]])", r"\1", text)
    return text


def main() -> None:
    with open(DOCS_JS, "r", encoding="utf-8") as fh:
        src = fh.read()
    obj_text = extract_docs_object(src)
    docs = None
    try:
        docs = eval_with_node(obj_text)
    except Exception as exc:  # noqa: BLE001
        print(f"node eval unavailable/failed ({exc}); using fallback parser", file=sys.stderr)
        try:
            docs = json.loads(js_to_json_like(obj_text))
        except Exception as exc2:  # noqa: BLE001
            raise SystemExit(f"failed to parse DOCS: {exc2}")

    with open(README, "r", encoding="utf-8") as fh:
        readme = fh.read()

    m = re.search(r'"version":\s*"([^"]+)"', open(os.path.join(ROOT, "apps", "desktop", "src-tauri", "tauri.conf.json"), encoding="utf-8").read())
    version = m.group(1) if m else ""

    bundle = {"docs": docs, "readme": readme, "docsVersion": version}
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(bundle, fh, ensure_ascii=False, separators=(",", ":"))
    zh = docs.get("zh", {}).get("groups", [])
    en = docs.get("en", {}).get("groups", [])
    print(f"wrote {OUT}: {os.path.getsize(OUT)} bytes, zh groups={len(zh)}, en groups={len(en)}, version={version}")


if __name__ == "__main__":
    main()