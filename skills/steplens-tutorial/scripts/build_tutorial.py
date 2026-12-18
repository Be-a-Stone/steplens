#!/usr/bin/env python3
"""根据 tutorial.json 生成 StepLens 兼容项目、单文件 HTML 与 Markdown 教程。

仅依赖 Python 3 标准库（>= 3.8）。
"""

from __future__ import annotations

import argparse
import base64
import html as html_lib
import json
import mimetypes
import os
import re
import shutil
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

STEP_KINDS = {
    "click",
    "double_click",
    "right_click",
    "key_press",
    "scroll",
    "type",
    "focus",
    "manual",
    "multi_select",
    "text_select",
    "zoom",
    "drag",
}

KIND_ALIASES = {
    "click": "click",
    "tap": "click",
    "double": "double_click",
    "doubleclick": "double_click",
    "double_click": "double_click",
    "right": "right_click",
    "rightclick": "right_click",
    "right_click": "right_click",
    "key": "key_press",
    "keypress": "key_press",
    "key_press": "key_press",
    "hotkey": "key_press",
    "scroll": "scroll",
    "type": "type",
    "input": "type",
    "fill": "type",
    "focus": "focus",
    "manual": "manual",
    "note": "manual",
    "multi_select": "multi_select",
    "multiselect": "multi_select",
    "text_select": "text_select",
    "textselect": "text_select",
    "zoom": "zoom",
    "drag": "drag",
}

KIND_LABELS = {
    "click": "点击",
    "double_click": "双击",
    "right_click": "右键",
    "key_press": "按键",
    "scroll": "滚动",
    "type": "输入",
    "focus": "定位",
    "manual": "操作",
    "multi_select": "多选",
    "text_select": "选中文字",
    "zoom": "缩放",
    "drag": "拖动",
}


def now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def safe_id(raw: Optional[str]) -> str:
    if raw:
        cleaned = re.sub(r"[^A-Za-z0-9_-]", "-", str(raw)).strip("-")
        if cleaned and len(cleaned) <= 64:
            return cleaned
    return uuid.uuid4().hex[:24]


def clamp01(v: Any, default: float = 0.0) -> float:
    try:
        n = float(v)
    except (TypeError, ValueError):
        return default
    return max(0.0, min(1.0, n))


def norm_rect(raw: Any) -> Optional[Dict[str, float]]:
    if not isinstance(raw, dict):
        return None
    rect = {
        "x": clamp01(raw.get("x")),
        "y": clamp01(raw.get("y")),
        "w": clamp01(raw.get("w")),
        "h": clamp01(raw.get("h")),
    }
    if rect["w"] <= 0 or rect["h"] <= 0:
        return None
    return rect


def norm_kind(raw: Any) -> str:
    key = re.sub(r"[\s-]+", "_", str(raw or "click").strip().lower())
    if key in STEP_KINDS:
        return key
    return KIND_ALIASES.get(key, "manual")


def resolve_image(base_dir: Path, raw: Any) -> Optional[Path]:
    if not raw:
        return None
    p = Path(str(raw)).expanduser()
    if not p.is_absolute():
        p = base_dir / p
    return p.resolve()


def build_document(
    spec: Dict[str, Any],
    spec_dir: Path,
    project_dir: Path,
    out_shots: Path,
) -> Dict[str, Any]:
    project_id = safe_id(spec.get("id"))
    title = str(spec.get("title") or "未命名教程").strip()
    created = now_iso()
    steps_out: List[Dict[str, Any]] = []
    shots_dir = project_dir / "shots"
    out_shots.mkdir(parents=True, exist_ok=True)

    raw_steps = spec.get("steps")
    if not isinstance(raw_steps, list) or not raw_steps:
        raise ValueError("tutorial.json 至少需要一个 steps 条目")

    for idx, raw in enumerate(raw_steps, start=1):
        if not isinstance(raw, dict):
            raise ValueError(f"第 {idx} 步不是对象")
        step_id = safe_id(raw.get("id") or f"step-{idx:02d}-{uuid.uuid4().hex[:6]}")
        shot: Optional[Dict[str, Any]] = None
        src_img = resolve_image(spec_dir, raw.get("image"))
        if src_img is not None:
            if not src_img.is_file():
                raise FileNotFoundError(f"找不到第 {idx} 步截图：{src_img}")
            ext = src_img.suffix.lower()
            if ext not in (".png", ".jpg", ".jpeg", ".webp", ".gif"):
                raise ValueError(f"第 {idx} 步截图格式不支持：{ext}")
            file_name = f"step-{idx:02d}{ext}"
            shutil.copyfile(src_img, shots_dir / file_name)
            shutil.copyfile(src_img, out_shots / file_name)
            shot = {
                "file": file_name,
                "screenIndex": 0,
                "scaleFactor": 1.0,
                "frameBounds": {"x": 0.0, "y": 0.0, "w": 0.0, "h": 0.0},
                "mode": "current",
            }

        highlight = norm_rect(raw.get("highlight"))
        annotation = None
        if highlight is not None:
            shape = str(raw.get("highlight", {}).get("shape") or "rect").lower()
            annotation = {
                "id": f"auto-{idx}",
                "kind": "ellipse" if shape == "ellipse" else "rect",
                "r": highlight,
                "confidence": 1.0,
            }

        manual_annotations: List[Dict[str, Any]] = []
        for j, ann in enumerate(raw.get("annotations") or [], start=1):
            rect = norm_rect(ann)
            if rect is None:
                continue
            shape = str(ann.get("shape") or "rect").lower()
            manual_annotations.append(
                {
                    "id": f"manual-{idx}-{j}",
                    "kind": "ellipse" if shape == "ellipse" else "rect",
                    "r": rect,
                    "confidence": 1.0,
                }
            )

        redactions: List[Dict[str, Any]] = []
        for j, red in enumerate(raw.get("redactions") or [], start=1):
            rect = norm_rect(red)
            if rect is None:
                continue
            kind = str(red.get("kind") or "blur").lower()
            redactions.append(
                {
                    "id": f"redact-{idx}-{j}",
                    "r": rect,
                    "kind": "fill" if kind == "fill" else "blur",
                }
            )

        text_annotations: List[Dict[str, Any]] = []
        for j, t in enumerate(raw.get("textAnnotations") or [], start=1):
            if not isinstance(t, dict):
                continue
            text = str(t.get("text") or "").strip()
            if not text:
                continue
            text_annotations.append(
                {
                    "id": f"text-{idx}-{j}",
                    "text": text,
                    "x": clamp01(t.get("x")),
                    "y": clamp01(t.get("y")),
                    "size": clamp01(t.get("size"), 0.03) or 0.03,
                }
            )

        target = raw.get("target")
        target_out = None
        if isinstance(target, dict):
            target_out = {
                "role": str(target.get("role") or ""),
                "name": str(target.get("name") or ""),
                "description": str(target.get("description") or ""),
                "path": str(target.get("path") or ""),
                "bounds": None,
            }

        steps_out.append(
            {
                "id": step_id,
                "kind": norm_kind(raw.get("kind")),
                "title": str(raw.get("title") or f"步骤 {idx}").strip(),
                "description": str(raw.get("description") or "").strip(),
                "key": raw.get("key") or None,
                "shot": shot,
                "target": target_out,
                "annotation": annotation,
                "manualAnnotations": manual_annotations,
                "textAnnotations": text_annotations,
                "redactions": redactions,
                "note": str(raw.get("note") or ""),
                "hidden": bool(raw.get("hidden", False)),
                "tMs": int(raw.get("tMs") or 0),
                "detail": None,
            }
        )

    return {
        "schemaVersion": 1,
        "id": project_id,
        "title": title,
        "createdAt": created,
        "updatedAt": created,
        "capture": {
            "appName": str(spec.get("appName") or "").strip(),
            "bundleId": str(spec.get("bundleId") or ""),
            "windowTitle": str(spec.get("windowTitle") or ""),
        },
        "screens": [],
        "steps": steps_out,
    }


def esc(v: Any) -> str:
    return html_lib.escape(str(v), quote=True)


def image_data_uri(path: Path) -> str:
    mime = mimetypes.guess_type(path.name)[0] or "image/png"
    data = base64.b64encode(path.read_bytes()).decode("ascii")
    return f"data:{mime};base64,{data}"


def render_overlays(step: Dict[str, Any]) -> str:
    parts: List[str] = []
    if step.get("annotation"):
        ann = step["annotation"]
        r = ann["r"]
        radius = "50%" if ann.get("kind") == "ellipse" else "10px"
        parts.append(
            f'<div class="mark auto" style="left:{r["x"]*100:.4f}%;top:{r["y"]*100:.4f}%;'
            f'width:{r["w"]*100:.4f}%;height:{r["h"]*100:.4f}%;border-radius:{radius}"></div>'
        )
    for ann in step.get("manualAnnotations") or []:
        r = ann["r"]
        radius = "50%" if ann.get("kind") == "ellipse" else "10px"
        parts.append(
            f'<div class="mark manual" style="left:{r["x"]*100:.4f}%;top:{r["y"]*100:.4f}%;'
            f'width:{r["w"]*100:.4f}%;height:{r["h"]*100:.4f}%;border-radius:{radius}"></div>'
        )
    for red in step.get("redactions") or []:
        r = red["r"]
        parts.append(
            f'<div class="redact" style="left:{r["x"]*100:.4f}%;top:{r["y"]*100:.4f}%;'
            f'width:{r["w"]*100:.4f}%;height:{r["h"]*100:.4f}%"></div>'
        )
    for t in step.get("textAnnotations") or []:
        parts.append(
            f'<span class="textmark" style="left:{t["x"]*100:.4f}%;top:{t["y"]*100:.4f}%;'
            f'font-size:{max(1.0, min(20.0, t["size"] * 100.0)):.3f}cqw">{esc(t["text"])}</span>'
        )
    return "".join(parts)


HTML_CSS = """
:root{--bg:#f6f7f9;--card:#fff;--ink:#1a1d21;--muted:#6b7280;--accent:#e8452c;--line:#e6e8ec}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 -apple-system,"PingFang SC","Segoe UI",Roboto,sans-serif}
.doc{max-width:880px;margin:0 auto;padding:48px 24px 80px}
header h1{margin:0 0 12px;font-size:34px;letter-spacing:-.02em}
.meta{display:flex;gap:8px;flex-wrap:wrap}
.chip{background:#eef0f3;color:var(--muted);border-radius:999px;padding:3px 12px;font-size:13px}
.steps{list-style:none;margin:36px 0 0;padding:0;display:flex;flex-direction:column;gap:28px}
.step{display:flex;gap:18px;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:20px;box-shadow:0 1px 2px rgba(16,24,40,.04)}
.num{flex:0 0 34px;height:34px;border-radius:50%;background:var(--accent);color:#fff;font-weight:600;display:flex;align-items:center;justify-content:center}
.body{flex:1;min-width:0}
.body h2{margin:2px 0 6px;font-size:19px}
.kind{display:inline-block;margin-left:8px;padding:1px 8px;border-radius:999px;background:#eef0f3;color:var(--muted);font-size:12px;font-weight:500;vertical-align:middle}
.desc{margin:0 0 14px;color:var(--muted)}
.shot{position:relative;border-radius:10px;overflow:hidden;border:1px solid var(--line);background:#fff;container-type:inline-size}
.shot img{display:block;width:100%;height:auto}
.mark{position:absolute;border:3px solid var(--accent);box-shadow:0 0 0 3px rgba(232,69,44,.18);pointer-events:none}
.mark.manual{border-color:#2f6fed;box-shadow:0 0 0 3px rgba(47,111,237,.18)}
.redact{position:absolute;background:#111;filter:blur(1px);opacity:.92}
.textmark{position:absolute;max-width:70%;white-space:pre-wrap;color:#fff;background:rgba(20,24,30,.82);padding:.12em .4em;border-radius:.35em;font-size:14px;line-height:1.35;box-shadow:0 1px 4px rgba(0,0,0,.25)}
footer{margin-top:40px;color:var(--muted);font-size:13px;text-align:center}
"""


def render_html(doc: Dict[str, Any], spec_dir: Path, out_dir: Path) -> str:
    parts: List[str] = []
    visible = [(n, s) for n, s in enumerate([s for s in doc["steps"] if not s.get("hidden")], start=1)]
    for n, step in visible:
        shot_html = ""
        shot = step.get("shot")
        if shot:
            # 从输出目录的 shots 读取（已复制），保证 HTML 自包含。
            img_path = out_dir / "shots" / shot["file"]
            data_uri = image_data_uri(img_path)
            shot_html = (
                f'<div class="shot"><img src="{data_uri}" alt="步骤 {n}" loading="lazy">'
                f'{render_overlays(step)}</div>'
            )
        desc = f'<p class="desc">{esc(step["description"])}</p>' if step.get("description") else ""
        kind = step.get("kind") or "manual"
        kind_html = f'<span class="kind">{esc(KIND_LABELS.get(kind, kind))}</span>'
        parts.append(
            f'<li class="step"><div class="num">{n}</div><div class="body">'
            f'<h2>{esc(step["title"])}{kind_html}</h2>{desc}{shot_html}</div></li>'
        )

    app_name = doc["capture"].get("appName") or ""
    app_chip = f'<span class="chip">{esc(app_name)}</span>' if app_name else ""
    count = len(visible)
    return (
        '<!doctype html>\n<html lang="zh-CN"><head><meta charset="utf-8">\n'
        '<meta name="viewport" content="width=device-width,initial-scale=1">\n'
        f'<title>{esc(doc["title"])}</title>\n<style>{HTML_CSS}</style></head>\n<body>\n<main class="doc">\n'
        f'<header><h1>{esc(doc["title"])}</h1><div class="meta">{app_chip}<span class="chip">{count} 步</span></div></header>\n'
        f'<ol class="steps">{"".join(parts)}</ol>\n'
        f'<footer>由 StepLens 生成 · {esc(doc["updatedAt"])}</footer>\n</main>\n</body></html>\n'
    )


def render_markdown(doc: Dict[str, Any]) -> str:
    out: List[str] = [f"# {doc['title']}\n\n"]
    meta_bits = []
    app_name = doc["capture"].get("appName") or ""
    if app_name:
        meta_bits.append(f"应用：{app_name}")
    visible = [s for s in doc["steps"] if not s.get("hidden")]
    meta_bits.append(f"{len(visible)} 步")
    out.append(f"_{' · '.join(meta_bits)}_\n\n")
    for n, step in enumerate(visible, start=1):
        out.append(f"## {n}. {step['title']}\n\n")
        if step.get("description"):
            out.append(f"{step['description']}\n\n")
        for t in step.get("textAnnotations") or []:
            out.append(f"> 标注：{t['text']}\n\n")
        if step.get("shot"):
            out.append(f"![步骤 {n}](shots/{step['shot']['file']})\n\n")
    out.append(f"---\n\n由 StepLens 生成 · {doc['updatedAt']}\n")
    return "".join(out)


def steplens_projects_dir() -> Path:
    env = os.environ.get("STEPLENS_PROJECTS_DIR")
    if env:
        return Path(env).expanduser()
    if sys.platform.startswith("win"):
        base = os.environ.get("APPDATA")
        if base:
            return Path(base) / "StepLens" / "projects"
        return Path.home() / "AppData" / "Roaming" / "StepLens" / "projects"
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / "StepLens" / "projects"
    return Path.home() / ".local" / "share" / "StepLens" / "projects"


def safe_filename(raw: str) -> str:
    s = re.sub(r"[\\/:*?\"<>|\r\n]+", "-", raw).strip(" .-")
    return s[:60] or "tutorial"


def main() -> int:
    ap = argparse.ArgumentParser(description="根据 tutorial.json 生成 StepLens 教程与兼容项目")
    ap.add_argument("spec", help="tutorial.json 路径")
    ap.add_argument("--out", default="tutorial-output", help="输出目录（默认 ./tutorial-output）")
    ap.add_argument("--name", help="HTML / Markdown 基础文件名（默认 tutorial）")
    ap.add_argument("--no-html", action="store_true", help="不生成 HTML")
    ap.add_argument("--no-markdown", action="store_true", help="不生成 Markdown")
    ap.add_argument("--install-steplens", action="store_true", help="将生成的 StepLens 项目安装到本机项目目录")
    args = ap.parse_args()

    spec_path = Path(args.spec).expanduser().resolve()
    if not spec_path.is_file():
        print(f"错误：找不到描述文件 {spec_path}", file=sys.stderr)
        return 2
    try:
        spec = json.loads(spec_path.read_text(encoding="utf-8"))
    except Exception as e:
        print(f"错误：tutorial.json 解析失败：{e}", file=sys.stderr)
        return 2
    if not isinstance(spec, dict):
        print("错误：tutorial.json 顶层必须是对象", file=sys.stderr)
        return 2

    out_dir = Path(args.out).expanduser().resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    out_shots = out_dir / "shots"
    project_root = out_dir / "steplens-project"

    try:
        project_id = safe_id(spec.get("id"))
        project_dir = project_root / project_id
        (project_dir / "shots").mkdir(parents=True, exist_ok=True)
        doc = build_document(spec, spec_path.parent, project_dir, out_shots)
        (project_dir / "document.json").write_text(
            json.dumps(doc, ensure_ascii=False, indent=2), encoding="utf-8"
        )
    except Exception as e:
        print(f"错误：{e}", file=sys.stderr)
        return 1

    base = safe_filename(args.name or spec.get("slug") or "tutorial")
    written: List[Path] = [project_dir / "document.json"]
    if not args.no_html:
        html_path = out_dir / f"{base}.html"
        html_path.write_text(render_html(doc, spec_path.parent, out_dir), encoding="utf-8")
        written.append(html_path)
    if not args.no_markdown:
        md_path = out_dir / f"{base}.md"
        md_path.write_text(render_markdown(doc), encoding="utf-8")
        written.append(md_path)

    print(f"已生成教程：{doc['title']}（{len(doc['steps'])} 步）")
    for p in written:
        print(f"  - {p}")
    print(f"  - StepLens 项目：{project_dir}")

    if args.install_steplens:
        target_root = steplens_projects_dir()
        target_root.mkdir(parents=True, exist_ok=True)
        dest = target_root / doc["id"]
        if dest.exists():
            shutil.rmtree(dest)
        shutil.copytree(project_dir, dest)
        print(f"已安装到 StepLens 项目目录：{dest}")
        print("重新打开 StepLens 即可在文档列表看到该教程。")
    else:
        print("如需在 StepLens 中打开：复制上面的项目文件夹到 %APPDATA%\\StepLens\\projects\\（macOS 为 ~/Library/Application Support/StepLens/projects/），或重新运行并加 --install-steplens。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
