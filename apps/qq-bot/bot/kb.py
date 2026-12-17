"""Product knowledge base: extracts README.md and the DOCS literal in apps/landing/docs.js.

The docs.js file is a browser IIFE, so we cannot import it. We extract the
`const DOCS = { ... };` object literal text and evaluate it as a JavaScript
expression with Node if available. On servers without Node we fall back to a
small hand-written parser for the subset used by docs.js (JSON-like object with
double-quoted strings and template literals for `html`).

Extraction is done once locally by scripts/build_kb.py and committed as a JSON
file inside the bot package; at runtime the bot refreshes README and optionally
docs from raw.githubusercontent.com. The local JSON is always the fallback.
"""
from __future__ import annotations

import json
import logging
import os
import re
import time
from dataclasses import dataclass, field
from typing import Any

import httpx

log = logging.getLogger("kb")

_HTML_TAG_RE = re.compile(r"<[^>]+>")
_WS_RE = re.compile(r"\s+")


def strip_html(html: str) -> str:
    text = _HTML_TAG_RE.sub(" ", html or "")
    text = text.replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", '"')
    text = text.replace("&#39;", "'")
    return _WS_RE.sub(" ", text).strip()


def _tokenize(text: str) -> list[str]:
    """Mixed Chinese/English tokenizer: ASCII words + CJK bigrams."""
    text = text.lower()
    tokens: list[str] = []
    tokens.extend(re.findall(r"[a-z0-9_]+", text))
    cjk = re.findall(r"[\u4e00-\u9fff]+", text)
    for run in cjk:
        if len(run) == 1:
            tokens.append(run)
        else:
            tokens.extend(run[i : i + 2] for i in range(len(run) - 1))
            tokens.extend(run[i : i + 3] for i in range(len(run) - 2))
    return tokens


@dataclass
class Chunk:
    lang: str
    group: str
    page_id: str
    page_title: str
    section_id: str
    section_title: str
    text: str
    tokens: list[str] = field(default_factory=list)
    tf: dict[str, int] = field(default_factory=dict)

    def cite(self) -> str:
        if self.section_id:
            return f"{self.group} / {self.page_title} · {self.section_title}"
        return f"{self.group} / {self.page_title}"


def _chunks_from_docs(docs: dict[str, Any]) -> list[Chunk]:
    chunks: list[Chunk] = []
    for lang in ("zh", "en"):
        data = docs.get(lang) or {}
        for group in data.get("groups", []):
            gtitle = group.get("title", "")
            for page in group.get("pages", []):
                pid = page.get("id", "")
                ptitle = page.get("title", "")
                lead = strip_html(page.get("lead", ""))
                for section in page.get("sections", []):
                    text = strip_html(section.get("html", ""))
                    if not text:
                        continue
                    body = f"{ptitle} / {section.get('title', '')}: {text}"
                    chunks.append(
                        Chunk(
                            lang=lang,
                            group=gtitle,
                            page_id=pid,
                            page_title=ptitle,
                            section_id=section.get("id", ""),
                            section_title=section.get("title", ""),
                            text=body,
                        )
                    )
                if lead:
                    chunks.append(
                        Chunk(
                            lang=lang,
                            group=gtitle,
                            page_id=pid,
                            page_title=ptitle,
                            section_id="",
                            section_title="",
                            text=f"{ptitle}: {lead}",
                        )
                    )
    return chunks


def _chunks_from_readme(markdown: str) -> list[Chunk]:
    chunks: list[Chunk] = []
    current_title = "README"
    buffer: list[str] = []

    def flush() -> None:
        text = strip_html(" ".join(buffer)).strip()
        if len(text) > 20:
            chunks.append(
                Chunk(
                    lang="zh",
                    group="README",
                    page_id="readme",
                    page_title=current_title,
                    section_id="",
                    section_title="",
                    text=f"{current_title}: {text}",
                )
            )

    for line in markdown.splitlines():
        if line.startswith("## ") or line.startswith("### "):
            flush()
            buffer = []
            current_title = line.lstrip("#").strip()
        elif line.startswith("```"):
            continue
        else:
            buffer.append(line)
    flush()
    return chunks


class KnowledgeBase:
    def __init__(self, docs: dict[str, Any], readme: str, docs_version: str = "") -> None:
        self.docs = docs or {}
        self.readme = readme or ""
        self.docs_version = docs_version
        self._chunks: list[Chunk] = []
        self._df: dict[str, int] = {}
        self._avgdl: float = 0.0
        self._built_at: float = 0.0
        self.rebuild()

    @classmethod
    def from_bundle(cls, bundle: dict[str, Any]) -> "KnowledgeBase":
        return cls(
            docs=bundle.get("docs") or {},
            readme=bundle.get("readme") or "",
            docs_version=bundle.get("docsVersion", ""),
        )

    def rebuild(self) -> None:
        self._chunks = _chunks_from_docs(self.docs) + _chunks_from_readme(self.readme)
        df: dict[str, int] = {}
        total_len = 0
        for chunk in self._chunks:
            toks = _tokenize(chunk.text)
            chunk.tokens = toks
            tf: dict[str, int] = {}
            for t in toks:
                tf[t] = tf.get(t, 0) + 1
            chunk.tf = tf
            for t in tf:
                df[t] = df.get(t, 0) + 1
            total_len += len(toks)
        self._df = df
        self._avgdl = (total_len / len(self._chunks)) if self._chunks else 1.0
        self._built_at = time.time()
        log.info("knowledge base built: %d chunks, %d unique terms", len(self._chunks), len(df))

    def search(self, query: str, lang: str = "zh", top_k: int = 4) -> list[tuple[float, Chunk]]:
        q_tokens = _tokenize(query)
        if not q_tokens or not self._chunks:
            return []
        n = len(self._chunks)
        k1 = 1.5
        b = 0.75
        lang_bonus = 0.15 if lang in ("zh", "en") else 0.0
        scored: list[tuple[float, Chunk]] = []
        for chunk in self._chunks:
            dl = len(chunk.tokens) or 1
            score = 0.0
            for t in set(q_tokens):
                f = chunk.tf.get(t, 0)
                if not f:
                    continue
                idf = ((n - self._df.get(t, 0) + 0.5) / (self._df.get(t, 0) + 0.5)) ** 1.0
                import math

                idf = math.log(1 + idf)
                score += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * dl / self._avgdl))
            if score <= 0:
                continue
            if chunk.lang == lang:
                score *= 1 + lang_bonus
            scored.append((score, chunk))
        scored.sort(key=lambda item: item[0], reverse=True)
        return scored[:top_k]

    def context_for(self, query: str, lang: str = "zh", top_k: int = 4) -> str:
        hits = self.search(query, lang, top_k)
        if not hits:
            return ""
        parts = []
        for idx, (_, c) in enumerate(hits, start=1):
            parts.append(f"[{idx}] {c.cite()}\n{c.text[:1200]}")
        return "\n\n".join(parts)

    def fallback_answer(self, query: str, lang: str = "zh") -> str | None:
        hits = self.search(query, lang, 3)
        if not hits or hits[0][0] < 2.0:
            return None
        best = hits[0][1]
        text = best.text
        # Keep the first ~260 characters for a concise reply.
        if len(text) > 300:
            text = text[:300].rstrip() + "…"
        if lang == "en":
            return f"From the StepLens docs — {best.cite()}:\n{text}"
        return f"根据 StepLens 文档（{best.cite()}）：\n{text}"

    @property
    def stats(self) -> dict[str, Any]:
        return {
            "chunks": len(self._chunks),
            "terms": len(self._df),
            "docsVersion": self.docs_version,
            "builtAt": int(self._built_at),
        }


async def refresh_from_network(settings, bundle: dict[str, Any]) -> dict[str, Any]:
    """Fetch README.md (and docs bundle if available) from GitHub raw.

    The docs bundle JSON is generated offline by scripts/build_kb.py and
    committed in the repo under apps/qq-bot/knowledge.json; at runtime we fetch
    that file plus README.md from raw.githubusercontent.com. Failures keep the
    previous bundle so the bot always has a usable KB.
    """
    updated = dict(bundle)
    base = settings.raw_repo_base.rstrip("/")
    async with httpx.AsyncClient(timeout=15.0, follow_redirects=True) as client:
        try:
            r = await client.get(f"{base}/README.md")
            if r.status_code == 200 and r.text.strip():
                updated["readme"] = r.text
                log.info("README.md refreshed (%d chars)", len(r.text))
        except Exception as exc:  # noqa: BLE001
            log.warning("README refresh failed: %s", exc)
        try:
            r = await client.get(f"{base}/apps/qq-bot/knowledge.json")
            if r.status_code == 200:
                data = r.json()
                if isinstance(data, dict) and data.get("docs"):
                    updated["docs"] = data["docs"]
                    updated["docsVersion"] = data.get("docsVersion", "")
                    log.info("docs KB refreshed (version %s)", updated.get("docsVersion"))
        except Exception as exc:  # noqa: BLE001
            log.debug("docs KB refresh skipped/failed: %s", exc)
    return updated


def load_local_bundle(path: str) -> dict[str, Any]:
    if not os.path.isfile(path):
        log.warning("knowledge bundle not found at %s, starting empty", path)
        return {"docs": {}, "readme": "", "docsVersion": ""}
    with open(path, "r", encoding="utf-8") as fh:
        return json.load(fh)