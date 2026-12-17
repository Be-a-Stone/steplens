"""OpenAI-compatible Responses API client (DeepSeek-compatible proxy).

Calls `POST {base_url}/responses` (OpenAI Responses API shape):
- `instructions` carries the system prompt;
- `input` carries the user content;
- `max_output_tokens` caps output; requests set `reasoning.effort="none"` and
  `enable_thinking=false` for plain-text mode (no chain-of-thought requested).
  Responses may still include `reasoning` items; only `message` / `output_text`
  parts are extracted.

Used for:
1. Answering product questions grounded in the knowledge base.
2. Parsing user feedback into an Issue title/body (structuring).

When LLM_API_KEY is not configured, the bot uses the KB fallback answer and
deterministic issue parsing rules.
"""
from __future__ import annotations

import json
import logging
import re
from typing import Any

import httpx

log = logging.getLogger("llm")

ANSWER_SYSTEM_ZH = """你是 StepLens 的 QQ 群产品助手。请只依据下面提供的 StepLens 产品文档片段回答群成员问题。
要求：
- 使用简体中文，简洁清晰，通常不超过 300 字。
- 不要编造文档中不存在的信息；如果文档没有答案，明确说明「文档中暂未找到相关内容」，并可建议查看文档页 https://lyq.homes/docs.html 或反馈问题。
- 不要输出 Markdown 标题，可以使用短列表。
- 回答末尾不要重复引用内容。
"""

ANSWER_SYSTEM_EN = """You are the StepLens QQ group product assistant. Answer only from the StepLens product documentation snippets below.
Requirements:
- Be concise (typically under 220 words), plain text or short lists, no Markdown headings.
- Never invent facts. If the snippets do not contain the answer, say the docs do not cover it and suggest https://lyq.homes/docs.html or filing feedback.
"""

ISSUE_SYSTEM = """你是 StepLens 的 GitHub Issue 整理助手。根据群成员提供的反馈问题，整理成一个 GitHub Issue。
只输出一个 JSON 对象，不要输出其他文字：
{"title": "简洁的标题（不超过 80 字）", "body": "Markdown 正文，包含问题描述、复现步骤（如能推断）、期望结果、环境（如提到）、来源 QQ 群聊反馈", "labels": ["from-qq"]}
要求：
- 保留用户原意，不要添加臆测的技术细节；无法推断的内容写「用户未提供」。
- 正文不要包含 QQ 号、openid 等个人身份信息。
- labels 默认 ["from-qq"]。
"""


class LLMError(Exception):
    pass


def extract_output_text(data: dict[str, Any]) -> str:
    """Extract assistant text from an OpenAI Responses API payload.

    Responses have `output: [item, ...]` where a final assistant message item
    has `type == "message"` and `content: [{type: "output_text", text: ...}]`.
    Reasoning items (`type == "reasoning"`) are ignored.
    """
    if not isinstance(data, dict):
        return ""
    if isinstance(data.get("output_text"), str) and data["output_text"].strip():
        return data["output_text"].strip()
    parts: list[str] = []
    for item in data.get("output") or []:
        if not isinstance(item, dict):
            continue
        if item.get("type") != "message":
            continue
        for content in item.get("content") or []:
            if not isinstance(content, dict):
                continue
            ctype = content.get("type")
            if ctype in ("output_text", "text"):
                text = content.get("text")
                if isinstance(text, str) and text:
                    parts.append(text)
    return "".join(parts).strip()


class LLMClient:
    def __init__(self, api_key: str, base_url: str = "https://api.deepseek.com", model: str = "deepseek-chat", timeout: float = 45.0) -> None:
        self.api_key = api_key
        self.base_url = base_url.rstrip("/")
        self.model = model
        self.timeout = timeout

    @property
    def enabled(self) -> bool:
        return bool(self.api_key)

    def build_payload(self, instructions: str, user_input: str, temperature: float = 0.2, max_output_tokens: int = 1200) -> dict[str, Any]:
        """纯文本模式请求体：显式关闭思考/推理，不请求 reasoning 输出。"""
        return {
            "model": self.model,
            "instructions": instructions,
            "input": user_input,
            "temperature": temperature,
            "max_output_tokens": max_output_tokens,
            "stream": False,
            "reasoning": {"effort": "none"},
            "enable_thinking": False,
        }

    async def _respond(self, instructions: str, user_input: str, temperature: float = 0.2, max_output_tokens: int = 1200) -> str:
        if not self.api_key:
            raise LLMError("LLM_API_KEY 未配置")
        payload = self.build_payload(instructions, user_input, temperature, max_output_tokens)
        async with httpx.AsyncClient(timeout=self.timeout) as client:
            r = await client.post(
                f"{self.base_url}/responses",
                headers={"Authorization": f"Bearer {self.api_key}", "Content-Type": "application/json"},
                json=payload,
            )
        if r.status_code != 200:
            raise LLMError(f"LLM API {r.status_code}: {r.text[:200]}")
        try:
            data = r.json()
        except Exception as exc:  # noqa: BLE001
            raise LLMError("invalid LLM response JSON") from exc
        if isinstance(data, dict) and data.get("error"):
            raise LLMError(f"LLM API error: {str(data['error'])[:200]}")
        if isinstance(data, dict):
            types = [it.get("type") for it in (data.get("output") or []) if isinstance(it, dict)]
            if "reasoning" in types:
                log.warning("LLM returned a reasoning item despite text-only mode; ignoring it")
        text = extract_output_text(data)
        if not text:
            status = data.get("status") if isinstance(data, dict) else None
            raise LLMError(f"empty LLM output (status={status})")
        return text

    async def answer_question(self, question: str, context: str, lang: str = "zh") -> str:
        if not context:
            return ""
        instructions = ANSWER_SYSTEM_ZH if lang != "en" else ANSWER_SYSTEM_EN
        user_input = f"文档片段：\n{context}\n\n群成员问题：{question}"
        return await self._respond(instructions, user_input, temperature=0.2, max_output_tokens=1200)

    async def structure_issue(self, feedback_text: str) -> dict[str, Any]:
        content = await self._respond(ISSUE_SYSTEM, feedback_text, temperature=0.1, max_output_tokens=1500)
        return parse_issue_json(content)


def parse_issue_json(content: str) -> dict[str, Any]:
    text = content.strip()
    # Strip fenced code blocks if present.
    m = re.search(r"```(?:json)?\s*(\{.*\})\s*```", text, re.S)
    if m:
        text = m.group(1)
    # Extract first JSON object.
    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end > start:
        text = text[start : end + 1]
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        data = {}
    title = str(data.get("title", "")).strip() or "群聊反馈"
    body = str(data.get("body", "")).strip() or ":placeholder:"
    labels = data.get("labels")
    if not isinstance(labels, list) or not labels:
        labels = ["from-qq"]
    labels = [str(x) for x in labels if str(x).strip()]
    return {"title": title[:200], "body": body, "labels": labels}


def fallback_structure_issue(feedback_text: str) -> dict[str, Any]:
    """Deterministic structuring used when no LLM key is configured."""
    text = feedback_text.strip()
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    first = lines[0] if lines else text
    title = re.sub(r"^(反馈|问题|建议|bug|issue)\s*[:：]?\s*", "", first, flags=re.I).strip()
    if len(title) > 80:
        title = title[:80] + "…"
    body_lines = [
        "## 问题描述",
        "",
        text or "用户未提供",
        "",
        "## 环境",
        "",
        "用户未提供",
        "",
        "## 来源",
        "",
        "QQ 群聊反馈（由 StepLens QQ 机器人记录；未包含用户身份信息）",
    ]
    return {"title": title or "群聊反馈", "body": "\n".join(body_lines), "labels": ["from-qq"]}