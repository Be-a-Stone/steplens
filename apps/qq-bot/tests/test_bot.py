"""Offline unit tests for the StepLens QQ bot core (no network/secrets)."""
from __future__ import annotations

import asyncio
import os
import sys
import tempfile
import unittest
from unittest.mock import AsyncMock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from bot.config import Settings, load_settings  # noqa: E402
from bot.kb import KnowledgeBase, load_local_bundle  # noqa: E402
from bot.llm import LLMClient, extract_output_text, fallback_smalltalk_reply, fallback_structure_issue, looks_like_smalltalk, parse_issue_json  # noqa: E402
from bot.main import Bot  # noqa: E402
from bot.state import StateStore  # noqa: E402


def _make_settings(state_dir: str, **overrides) -> Settings:
    defaults = dict(
        qq_app_id="test-app",
        qq_app_secret="test-secret",
        github_token="",
        state_dir=state_dir,
        log_file=os.path.join(state_dir, "test.log"),
    )
    defaults.update(overrides)
    return Settings(**defaults)  # type: ignore[arg-type]


class DummyQQ:
    def __init__(self) -> None:
        self.sent: list[tuple[str, str, str | None]] = []

    async def send_group_message(self, group_openid: str, content: str, msg_id: str | None = None, msg_seq: int | None = None):
        self.sent.append(("group", content, msg_id))
        return {}

    async def send_c2c_message(self, user_openid: str, content: str, msg_id: str | None = None, msg_seq: int | None = None):
        self.sent.append(("c2c", content, msg_id))
        return {}


class DummyGitHub:
    def __init__(self) -> None:
        self.created: list[dict] = []
        self.searched: list[str] = []

    async def create_issue(self, title, body, labels=None):
        self.created.append({"title": title, "body": body, "labels": labels})
        return {"number": 42, "title": title, "html_url": "https://github.com/Be-a-Stone/steplens/issues/42"}

    async def search_issues(self, query, limit=5):
        self.searched.append(query)
        return []


class BotTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.settings = _make_settings(self.tmp.name)
        self.bot = Bot(self.settings)
        self.bot.qq = DummyQQ()  # type: ignore[assignment]
        self.bot.github = DummyGitHub()  # type: ignore[assignment]

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_kb_loaded_and_search(self) -> None:
        self.assertGreater(len(self.bot.kb._chunks), 20)
        hits = self.bot.kb.search("怎么导出 PDF", lang="zh")
        self.assertTrue(hits)
        self.assertIn("导出", hits[0][1].text)
        hits_en = self.bot.kb.search("how to export PDF", lang="en")
        self.assertTrue(hits_en)

    def test_kb_fallback_answer_when_no_llm(self) -> None:
        self.assertFalse(self.bot.llm.enabled)
        answer = self.bot.kb.fallback_answer("快捷键 开始录制", lang="zh")
        self.assertIsNotNone(answer)
        self.assertIn("快捷键", answer or "")

    def test_route_help_and_docs(self) -> None:
        ctx = {"kind": "group", "target": "G1", "msg_id": "m1", "user_id": "U1", "group": "G1"}

        async def run():
            await self.bot._route(ctx, "帮助")
            await self.bot._route(ctx, "文档")

        asyncio.run(run())
        sent = self.bot.qq.sent  # type: ignore[attr-defined]
        self.assertEqual(len(sent), 2)
        self.assertIn("使用说明", sent[0][1])
        self.assertIn("docs.html", sent[1][1])

    def test_route_question_uses_kb_fallback(self) -> None:
        ctx = {"kind": "group", "target": "G1", "msg_id": "m2", "user_id": "U2", "group": "G1"}

        async def run():
            await self.bot._route(ctx, "怎么导出 PDF？")

        asyncio.run(run())
        sent = self.bot.qq.sent  # type: ignore[attr-defined]
        self.assertEqual(len(sent), 1)
        self.assertIn("StepLens", sent[0][1])

    def test_issue_flow_creates_automatically(self) -> None:
        self.bot.settings = _make_settings(self.tmp.name, github_token="test-token")
        ctx = {"kind": "group", "target": "G1", "msg_id": "m3", "user_id": "U3", "group": "G1"}

        async def run():
            await self.bot._route(ctx, "反馈：导出 PDF 时第 3 步截图缺失")

        asyncio.run(run())
        sent = self.bot.qq.sent  # type: ignore[attr-defined]
        self.assertEqual(len(sent), 1)
        self.assertIn("#42", sent[0][1])
        self.assertIn("Issue 已创建", sent[0][1])
        self.assertIsNone(self.bot.state.get_pending_issue("U3"))
        self.assertEqual(len(self.bot.github.created), 1)  # type: ignore[attr-defined]
        issue = self.bot.github.created[0]  # type: ignore[attr-defined]
        self.assertIn("导出 PDF", issue["title"])
        self.assertIn("from-qq", issue["labels"])
        self.assertNotIn("openid", issue["body"].lower())

    def test_issue_feedback_creates_once_without_confirm(self) -> None:
        self.bot.settings = _make_settings(self.tmp.name, github_token="test-token")
        ctx = {"kind": "group", "target": "G1", "msg_id": "m4", "user_id": "U4", "group": "G1"}

        async def run():
            await self.bot._route(ctx, "反馈：无法录音")
            # 原先的「确认」不再触发第二次创建
            await self.bot._answer_question(ctx, "确认")

        asyncio.run(run())
        self.assertIsNone(self.bot.state.get_pending_issue("U4"))
        self.assertEqual(len(self.bot.github.created), 1)  # type: ignore[attr-defined]
        sent = self.bot.qq.sent  # type: ignore[attr-defined]
        self.assertIn("Issue 已创建", sent[0][1])

    def test_event_dedup_and_rate_limit(self) -> None:
        payload = {
            "id": "evt-1",
            "group_openid": "G1",
            "author": {"member_openid": "U1"},
            "content": " 帮助 ",
        }

        async def run():
            await self.bot._handle_dispatch("GROUP_AT_MESSAGE_CREATE", payload)
            await self.bot._handle_dispatch("GROUP_AT_MESSAGE_CREATE", payload)

        asyncio.run(run())
        sent = self.bot.qq.sent  # type: ignore[attr-defined]
        self.assertEqual(len(sent), 1)

    def test_empty_at_message_gets_prompt_reply(self) -> None:
        ctx = {"kind": "group", "target": "G1", "msg_id": "m-empty", "user_id": "U9", "group": "G1"}

        async def run():
            await self.bot._handle_dispatch(
                "GROUP_AT_MESSAGE_CREATE",
                {"id": "evt-empty", "group_openid": "G1", "author": {"member_openid": "U9"}, "content": "  <@!123>  "},
            )

        asyncio.run(run())
        sent = self.bot.qq.sent  # type: ignore[attr-defined]
        self.assertEqual(len(sent), 1)
        self.assertIn("帮助", sent[0][1])

    def test_group_message_create_event_is_handled(self) -> None:
        ctx_events = []
        async def run():
            await self.bot._handle_dispatch(
                "GROUP_MESSAGE_CREATE",
                {"id": "evt-gm-1", "group_openid": "G1", "author": {"member_openid": "U5"}, "content": "帮助"},
            )
        asyncio.run(run())
        sent = self.bot.qq.sent  # type: ignore[attr-defined]
        self.assertEqual(len(sent), 1)
        self.assertIn("StepLens", sent[0][1])

    def test_extract_output_text_from_responses_payload(self) -> None:
        payload = {
            "status": "completed",
            "output": [
                {"type": "reasoning", "summary": [], "content": [{"type": "reasoning_text", "text": "thinking..."}]},
                {"type": "message", "role": "assistant", "content": [{"type": "output_text", "text": "StepLens 支持导出 PDF。"}]},
            ],
        }
        self.assertEqual(extract_output_text(payload), "StepLens 支持导出 PDF。")
        self.assertEqual(extract_output_text({"output_text": "OK"}), "OK")
        self.assertEqual(extract_output_text({"output": []}), "")
        self.assertEqual(extract_output_text({}), "")

    def test_llm_payload_is_text_only_without_reasoning(self) -> None:
        client = LLMClient("k", "https://example.test/v1", "deepseek-v4.1-flash-1214")
        payload = client.build_payload("sys", "user")
        self.assertEqual(payload["reasoning"], {"effort": "none"})
        self.assertIs(payload["enable_thinking"], False)
        self.assertEqual(payload["input"], "user")
        self.assertEqual(payload["instructions"], "sys")
        # 不应通过 thinking 对象或 reasoning.effort=low/medium 请求思考内容
        self.assertNotIn("thinking", payload)
        self.assertNotEqual(payload["reasoning"].get("effort"), "low")

    def test_smalltalk_detection(self) -> None:
        for t in ["你好", "您好！", "在吗？", "谢谢", "谢谢你", "早上好", "晚安", "再见", "哈哈", "你是谁", "你能做什么", "hello", "thanks!", "good morning"]:
            self.assertTrue(looks_like_smalltalk(t), t)
        for t in ["怎么导出 PDF？", "快捷键是什么", "AI 自动生成支持 macOS 吗", "导出文件在哪里"]:
            self.assertFalse(looks_like_smalltalk(t), t)

    def test_smalltalk_fallback_reply(self) -> None:
        self.assertIn("不客气", fallback_smalltalk_reply("谢谢", "zh") or "")
        self.assertIn("你好", fallback_smalltalk_reply("你好", "zh") or "")
        self.assertNotIn("文档中暂未找到", fallback_smalltalk_reply("谢谢", "zh") or "")

    def test_route_smalltalk_without_llm_gets_friendly_reply(self) -> None:
        ctx = {"kind": "group", "target": "G1", "msg_id": "m-hello", "user_id": "U6", "group": "G1"}

        async def run():
            await self.bot._route(ctx, "你好")
            await self.bot._route(ctx, "谢谢")

        asyncio.run(run())
        sent = self.bot.qq.sent  # type: ignore[attr-defined]
        self.assertEqual(len(sent), 2)
        self.assertIn("你好", sent[0][1])
        self.assertIn("不客气", sent[1][1])

    def test_llm_answer_question_without_context_uses_chat_prompt(self) -> None:
        captured = {}
        client = LLMClient("k", "https://example.test/v1", "deepseek-v4.1-flash-1214")

        async def fake_respond(instructions, user_input, temperature=0.2, max_output_tokens=1200):
            captured["instructions"] = instructions
            captured["user_input"] = user_input
            return "你好！有什么可以帮你？"

        client._respond = fake_respond  # type: ignore[method-assign]

        async def run():
            return await client.answer_question("你好", "", "zh")

        ans = asyncio.run(run())
        self.assertIn("寒暄", captured["instructions"])
        self.assertIn("不要猜测或编造", captured["instructions"])
        self.assertEqual(captured["user_input"], "你好")
        self.assertIn("你好", ans)

    def test_llm_answer_question_with_context_uses_docs_prompt(self) -> None:
        captured = {}
        client = LLMClient("k", "https://example.test/v1", "deepseek-v4.1-flash-1214")

        async def fake_respond(instructions, user_input, temperature=0.2, max_output_tokens=1200):
            captured["instructions"] = instructions
            captured["user_input"] = user_input
            return "根据文档……"

        client._respond = fake_respond  # type: ignore[method-assign]

        async def run():
            return await client.answer_question("怎么导出 PDF", "[1] 导出 / PDF\n支持导出 PDF", "zh")

        asyncio.run(run())
        self.assertIn("只依据下面提供的 StepLens 产品文档片段", captured["instructions"])
        self.assertIn("文档片段", captured["user_input"])

    def test_parse_issue_json_and_fallback(self) -> None:
        data = parse_issue_json('```json\n{"title": "导出失败", "body": "details", "labels": ["bug", "from-qq"]}\n```')
        self.assertEqual(data["title"], "导出失败")
        self.assertEqual(data["labels"], ["bug", "from-qq"])
        fb = fallback_structure_issue("反馈：导出 PDF 时截图缺失")
        self.assertIn("导出 PDF", fb["title"])
        self.assertIn("from-qq", fb["labels"])

    def test_state_store_pending_ttl(self) -> None:
        store = StateStore(self.tmp.name)
        store.set_pending_issue("u", "t", "b", ["from-qq"])
        self.assertIsNotNone(store.get_pending_issue("u"))
        store.clear_pending_issue("u")
        self.assertIsNone(store.get_pending_issue("u"))


if __name__ == "__main__":
    unittest.main()