"""StepLens QQ official group bot entrypoint.

Run: python -m bot.main
"""
from __future__ import annotations

import asyncio
import json
import logging
import re
import signal
import sys
import time
from typing import Any

from aiohttp import web

from .config import Settings, load_settings
from .github import GitHubClient, GitHubError
from .kb import KnowledgeBase, load_local_bundle, refresh_from_network
from .llm import LLMClient, LLMError, fallback_smalltalk_reply, fallback_structure_issue, looks_like_smalltalk
from .logging_setup import setup_logging
from .qq import INTENT_GROUP_AND_C2C_EVENT, QQClient, QQError, gateway_session
from .state import StateStore

log = logging.getLogger("bot")

HELP_ZH = (
    "StepLens 群助手使用说明：\n"
    "• @我 直接提问产品问题，例如：怎么导出 PDF？\n"
    "• @我 反馈问题/建议：<描述>，我会自动整理并创建 GitHub Issue\n"
    "• 发送「文档」获取在线文档地址；发送「帮助」查看本说明\n"
    "文档：https://lyq.homes/docs.html"
)
HELP_EN = (
    "StepLens group assistant:\n"
    "• @me <question> to ask about StepLens\n"
    "• @me feedback <details> to automatically file a GitHub issue\n"
    "• Send \"docs\" for the docs URL; \"help\" for this message\n"
    "Docs: https://lyq.homes/docs.html"
)

ISSUE_PREFIX_RE = re.compile(
    r"^(?:/issue\b|反馈(?:问题)?\s*[:：]?|问题反馈\s*[:：]?|提个?\s*(?:bug|issue)\s*[:：]?|提交\s*(?:issue|反馈)\s*[:：]?|bug\s*[:：]?|issue\s*[:：]?|建议\s*[:：]?|feedback\s*[:：]?)\s*",
    re.IGNORECASE,
)
ISSUE_KEYWORD_RE = re.compile(r"(反馈问题|问题反馈|提个?\s*(?:bug|issue)|提交\s*(?:issue|反馈)|创建\s*issue|我要反馈|file (?:an? )?issue|report (?:a )?bug)", re.IGNORECASE)
PRODUCT_KEYWORD_RE = re.compile(
    r"(stepslens|导出|导入|录制|圈选|截图|点击|快捷键|热键|标注|打码|马赛克|水印|主题|深色|浅色|"
    r"插件|csdn|公众号|知乎|掘金|ai\s*文案|自动生成|电脑操控|屏幕操控|mcp|浏览器扩展|扩展|skill|教程|文档|"
    r"安装|更新|版本|升级|下载|macos|mac\b|windows|win\b|android|安卓|apk|dmg|数据目录|存储|备份|迁移|"
    r"pdf|word|docx|markdown|html|分享|设置|悬浮球|悬浮窗|首选项|试用|价格|收费|付费|免费|授权|开源|star|"
    r"怎么用|如何使用|在哪|在哪里|支持吗|不支持|报错|失败|bug|issue)",
    re.IGNORECASE,
)
KB_MIN_SCORE = 5.5


def _is_directed_group_event(event_type: str, d: dict[str, Any], bot_ids: set[str], raw: str) -> bool:
    """Whether a group message is addressed to the bot (@bot or GROUP_AT_MESSAGE_CREATE)."""
    if event_type == "GROUP_AT_MESSAGE_CREATE":
        return True
    for m in d.get("mentions") or []:
        if not isinstance(m, dict):
            continue
        if m.get("is_you") or m.get("bot") is True or m.get("is_bot") is True:
            return True
        for key in ("id", "member_openid", "user_openid", "openid"):
            mid = str(m.get(key) or "")
            if mid and bot_ids and mid in bot_ids:
                return True
    # Content may carry an explicit <@!id> / <@id> mention when mentions metadata is absent.
    for token in bot_ids:
        if token and (f"<@{token}>" in raw or f"<@!{token}>" in raw):
            return True
    return False


class Bot:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.state = StateStore(settings.state_dir)
        self.kb = KnowledgeBase.from_bundle(self._bundle())
        self.qq = QQClient(settings.qq_app_id, settings.qq_app_secret, settings.qq_api_base, settings.token_url)
        # 沙箱网关独立客户端：沙箱群消息只在 sandbox 网关推送，生产群走生产网关。
        self.qq_sandbox = (
            QQClient(settings.qq_app_id, settings.qq_app_secret, "https://sandbox.api.sgroup.qq.com", settings.token_url, token_owner=self.qq)
            if settings.qq_connect_sandbox
            else None
        )
        self.llm = LLMClient(settings.llm_api_key, settings.llm_base_url, settings.llm_model, settings.llm_timeout)
        self.github = GitHubClient(settings.github_token, settings.github_repo, settings.github_api_base)
        self.started_at = int(time.time())
        self.status: dict[str, Any] = {
            "ready": False,
            "connected": False,
            "lastHeartbeat": None,
            "lastEventAt": None,
            "lastEventType": None,
            "sessionId": None,
            "gateway": None,
        }
        self.stop_event = asyncio.Event()

    def _bundle(self) -> dict[str, Any]:
        import os

        bundle_path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "knowledge.json")
        return load_local_bundle(bundle_path)

    async def refresh_kb_loop(self) -> None:
        interval = max(0.5, self.settings.kb_refresh_hours) * 3600
        while not self.stop_event.is_set():
            try:
                bundle = self._bundle()
                bundle["readme"] = self.kb.readme
                bundle["docs"] = self.kb.docs
                bundle["docsVersion"] = self.kb.docs_version
                updated = await refresh_from_network(self.settings, bundle)
                changed = updated.get("readme") != self.kb.readme or updated.get("docs") != self.kb.docs
                if changed:
                    self.kb = KnowledgeBase.from_bundle(updated)
                    log.info("knowledge base refreshed from network")
            except Exception as exc:  # noqa: BLE001
                log.warning("KB refresh error: %s", exc)
            try:
                await asyncio.wait_for(self.stop_event.wait(), timeout=interval)
            except asyncio.TimeoutError:
                pass

    # ---------------- message handling ----------------
    async def on_event(self, msg: dict[str, Any]) -> None:
        try:
            await self._handle_dispatch(msg.get("t", ""), msg.get("d") or {}, gateway=msg.get("_gateway", "prod"))
        except Exception:  # noqa: BLE001
            log.exception("event handling failed for %s", msg.get("t"))

    async def _reply(self, ctx: dict[str, Any], content: str) -> None:
        # QQ content limit is generous, but keep replies compact.
        content = content.strip()[:1800]
        msg_id = ctx.get("msg_id")
        msg_seq = ctx.get("msg_seq", 1)
        try:
            client = self.qq_sandbox if (ctx.get("sandbox") and self.qq_sandbox is not None) else self.qq
            if ctx["kind"] == "group":
                await client.send_group_message(ctx["target"], content, msg_id, msg_seq)
            else:
                await client.send_c2c_message(ctx["target"], content, msg_id, msg_seq)
            self._record_history(ctx, content, "bot")
            log.info("reply sent kind=%s gateway=%s len=%d", ctx["kind"], ctx.get("gateway", "prod"), len(content))
        except Exception as exc:  # noqa: BLE001
            log.error("reply failed kind=%s gateway=%s: %s", ctx["kind"], ctx.get("gateway", "prod"), exc)

    def _scope(self, ctx: dict[str, Any]) -> str:
        return f"group:{ctx['group']}" if ctx["kind"] == "group" else f"c2c:{ctx['target']}"

    def _bot_ids(self) -> set[str]:
        ids = {
            str(v)
            for v in (
                self.status.get("botUserId"),
                self.settings.qq_app_id,
            )
            if v
        }
        return ids

    def _record_history(self, ctx: dict[str, Any], content: str, role: str, author_alias: str = "") -> None:
        text = (content or "").strip()
        if not text:
            return
        scope = self._scope(ctx)
        if role == "bot":
            alias = "小步"
            author_id = str(self.status.get("botUserId") or "bot")
        else:
            author_id = ctx.get("user_id") or ""
            alias = author_alias or self.state.alias_for(scope, author_id, str(self.status.get("botUserId") or ""))
        self.state.add_history(
            scope=scope,
            role=role,
            content=text,
            author_id=author_id,
            author_alias=alias,
            msg_id=str(ctx.get("msg_id") or ""),
            max_keep_per_scope=self.settings.history_max_keep,
        )

    def _history_text(self, ctx: dict[str, Any]) -> str:
        """Format the bounded recent conversation (excluding the current message) for the LLM."""
        scope = self._scope(ctx)
        rows = self.state.recent_history(
            scope,
            limit=self.settings.history_limit,
            window_minutes=self.settings.history_window_minutes,
        )
        current_id = str(ctx.get("msg_id") or "")
        lines: list[str] = []
        for row in rows:
            if current_id and row.get("msg_id") == current_id and row.get("role") == "user":
                continue
            ts = time.strftime("%H:%M", time.localtime(int(row.get("created_at") or 0)))
            alias = row.get("author_alias") or "群友"
            content = str(row.get("content") or "").replace("\n", " ").strip()
            if len(content) > 180:
                content = content[:180] + "…"
            lines.append(f"[{ts}] {alias}: {content}")
        text = "\n".join(lines[-max(1, self.settings.history_limit):])
        if len(text) > 3500:
            text = text[-3500:]
        return text

    async def _handle_dispatch(self, event_type: str, d: dict[str, Any], gateway: str = "prod") -> None:
        sandbox = gateway == "sandbox"
        raw_content = d.get("content", "") or ""
        directed = True
        if event_type in ("GROUP_AT_MESSAGE_CREATE", "GROUP_MESSAGE_CREATE"):
            log.info("group event payload keys=%s mentions=%s", sorted(d.keys()), len(d.get("mentions") or []))
            group_openid = d.get("group_openid") or (d.get("group_id") or "")
            author = d.get("author") or {}
            user_id = author.get("member_openid") or author.get("id") or ""
            ctx = {"kind": "group", "target": group_openid, "msg_id": d.get("id"), "user_id": user_id, "group": group_openid, "sandbox": sandbox, "gateway": gateway}
            directed = _is_directed_group_event(event_type, d, self._bot_ids(), raw_content)
        elif event_type == "C2C_MESSAGE_CREATE":
            author = d.get("author") or {}
            user_id = author.get("openid") or author.get("user_openid") or author.get("id") or ""
            ctx = {"kind": "c2c", "target": user_id, "msg_id": d.get("id"), "user_id": user_id, "group": "", "sandbox": sandbox, "gateway": gateway}
        else:
            log.info("ignored event %s keys=%s", event_type, sorted(d.keys())[:12])
            return

        msg_id = ctx.get("msg_id") or ""
        if not msg_id:
            log.warning("event=%s missing msg id; ignored", event_type)
            return
        if self.state.seen_before(msg_id):
            log.debug("duplicate event %s ignored", msg_id)
            return
        if ctx["kind"] == "group" and self.settings.allowed_groups and ctx["group"] not in self.settings.allowed_groups:
            log.info("ignored message from non-allowed group")
            return

        text = self._clean_content(raw_content)
        ctx["directed"] = directed
        # 群内所有消息都记入本地有界上下文；未 @ 的普通消息只记录，不回复、不建 Issue。
        if text:
            self._record_history(ctx, text, "user")
        if ctx["kind"] == "group" and not directed:
            log.info("group message not addressed to bot; stored as context only (len=%d)", len(text))
            return

        if not text:
            # QQ 群里只 @ 机器人不输入文字时也要回应，避免用户以为机器人没上线。
            log.info("event=%s kind=%s empty_content -> prompt", event_type, ctx["kind"])
            await self._reply(ctx, HELP_EN if (ctx["kind"] == "group" and not raw_content.strip()) else HELP_ZH)
            return
        log.info("event=%s kind=%s lang=%s len=%d mentions_bot=%s", event_type, ctx["kind"], self._detect_lang(text), len(text), directed and ctx["kind"] == "group")

        if not self.state.allow_rate(ctx["user_id"], "msg", self.settings.rate_limit_per_minute, self.settings.rate_limit_per_day):
            await self._reply(ctx, "你发送得太频繁啦，请稍后再试。")
            return
        await self._route(ctx, text)

    @staticmethod
    def _clean_content(content: str) -> str:
        text = (content or "").strip()
        text = re.sub(r"^<@!?\d+>\s*", "", text)
        if text.startswith("/"):
            text = text[1:]
        return text.strip()

    def _detect_lang(self, text: str) -> str:
        cjk = len(re.findall(r"[\u4e00-\u9fff]", text))
        return "zh" if cjk >= 2 else "en"

    async def _route(self, ctx: dict[str, Any], text: str) -> None:
        user_id = ctx["user_id"]
        low = text.lower()

        if low in ("帮助", "help", "?", "？", "菜单"):
            await self._reply(ctx, HELP_ZH if self._detect_lang(text) == "zh" else HELP_EN)
            return
        if low in ("文档", "docs", "doc", "文档地址"):
            await self._reply(ctx, "StepLens 产品文档：https://lyq.homes/docs.html\n官网：https://lyq.homes/")
            return

        # Explicit issue command or feedback intent.
        m = ISSUE_PREFIX_RE.match(text)
        if m and len(text) > m.end():
            feedback = text[m.end():].strip()
            if len(feedback) < 4:
                await self._reply(ctx, "请补充更具体的反馈内容，例如：@我 反馈：导出 PDF 时第 3 步截图缺失。")
                return
            if not ctx.get("user_id") or not self.state.allow_rate(user_id, "issue", self.settings.issue_limit_per_day, self.settings.issue_limit_per_day):
                await self._reply(ctx, "今天创建 Issue 的次数已达上限，请明天再试。")
                return
            await self._prepare_issue(ctx, feedback)
            return
        if ISSUE_KEYWORD_RE.search(text) and len(text) <= 400:
            # If the message is mostly a bug report/feedback sentence (no question mark), route to issue flow.
            if "?" not in text and "？" not in text and not re.search(r"(怎么|如何|为什么|在哪|能否|可以吗|how|why|what|where)", text, re.I):
                await self._prepare_issue(ctx, text)
                return

        await self._answer_question(ctx, text)

    async def _prepare_issue(self, ctx: dict[str, Any], feedback: str) -> None:
        lang = self._detect_lang(feedback)
        if self.llm.enabled:
            try:
                draft = await self.llm.structure_issue(feedback)
            except LLMError as exc:
                log.warning("LLM issue structuring failed, using fallback: %s", exc)
                draft = fallback_structure_issue(feedback)
        else:
            draft = fallback_structure_issue(feedback)
        draft["body"] = draft["body"].replace(":placeholder:", feedback)
        if "from-qq" not in draft["labels"]:
            draft["labels"].append("from-qq")

        # 反馈问题直接创建 GitHub Issue，不再生成草稿等待确认。
        await self._create_issue(ctx, {"title": draft["title"], "body": draft["body"], "labels": draft["labels"]})

    async def _create_issue(self, ctx: dict[str, Any], draft: dict[str, Any]) -> None:
        self.state.clear_pending_issue(ctx["user_id"])
        if not self.settings.has_github:
            await self._reply(ctx, "GitHub 集成尚未配置，暂时无法创建 Issue。")
            return
        try:
            issue = await self.github.create_issue(draft["title"], draft["body"], draft.get("labels") or ["from-qq"])
        except GitHubError as exc:
            log.error("create issue failed: %s", exc)
            await self._reply(ctx, "创建 Issue 失败，请稍后再试或前往 https://github.com/Be-a-Stone/steplens/issues 手动提交。")
            return
        await self._reply(ctx, f"Issue 已创建：#{issue.get('number')} {issue.get('title')}\n{issue.get('html_url')}")

    def _product_context(self, question: str, lang: str, history: str = "") -> tuple[bool, str]:
        """Return (product_like, context). Product context only uses strong KB hits.

        For short follow-up questions (e.g. "在哪里？") with no direct hit, retry the
        retrieval with the recent conversation as extra query terms so references like
        "那个" can be resolved from context.
        """
        def _strong(q: str):
            hits = self.kb.search(q, lang=lang, top_k=4)
            return [(score, chunk) for score, chunk in hits if score >= KB_MIN_SCORE]

        strong = _strong(question)
        if not strong and history.strip() and len(question) <= 40:
            tail = " ".join(line.split(":", 1)[-1].strip() for line in history.strip().splitlines()[-6:])
            strong = _strong(f"{question} {tail[-400:]}")
        product_like = bool(strong) or bool(PRODUCT_KEYWORD_RE.search(question))
        if not product_like:
            return False, ""
        parts = []
        for idx, (_, chunk) in enumerate(strong[:3], start=1):
            parts.append(f"[{idx}] {chunk.cite()}\n{chunk.text[:1000]}")
        return True, "\n\n".join(parts)

    def _not_found_reply(self, lang: str) -> str:
        if lang == "en":
            return (
                "I couldn't find this in the StepLens docs. Check https://lyq.homes/docs.html "
                "or @me feedback <details> to file an issue."
            )
        return (
            "文档中暂未找到相关内容。可以查看 https://lyq.homes/docs.html ，"
            "或发送「反馈：具体问题」让我帮你创建 GitHub Issue。"
        )

    async def _answer_question(self, ctx: dict[str, Any], question: str) -> None:
        lang = self._detect_lang(question)
        smalltalk = looks_like_smalltalk(question)
        history = self._history_text(ctx)
        product_like, context = (False, "") if smalltalk else self._product_context(question, lang, history)
        answer = ""
        if product_like and not context:
            # 明确的 StepLens 产品问题但没有可信文档片段：直接回复未找到，避免模型编造。
            answer = self._not_found_reply(lang)
            log.info("product question without strong KB hit -> not-found reply")
        else:
            if self.llm.enabled:
                try:
                    # 产品问题携带知识库上下文与近期群聊记录；闲聊不携带文档片段。
                    answer = await self.llm.answer_question(
                        question,
                        context,
                        lang,
                        history=history,
                        scene=ctx.get("kind", "group"),
                    )
                except LLMError as exc:
                    log.warning("LLM answer failed, using fallback: %s", exc)
            if not answer:
                if smalltalk or not product_like:
                    answer = fallback_smalltalk_reply(question, lang) or ""
                if not answer:
                    answer = self.kb.fallback_answer(question, lang) or ""
            if not answer:
                answer = self._not_found_reply(lang)
        await self._reply(ctx, answer)

    # ---------------- gateway loop / health ----------------
    async def gateway_loop(self, client: QQClient | None = None, tag: str = "prod") -> None:
        client = client or self.qq
        backoff = 1.0
        while not self.stop_event.is_set():
            try:
                await gateway_session(client, INTENT_GROUP_AND_C2C_EVENT, self.on_event, self.status, self.stop_event, tag=tag)
                backoff = 1.0
            except asyncio.CancelledError:
                raise
            except Exception as exc:  # noqa: BLE001
                log.warning("[%s] gateway session ended: %s", tag, exc)
            if self.stop_event.is_set():
                break
            try:
                await asyncio.wait_for(self.stop_event.wait(), timeout=backoff)
            except asyncio.TimeoutError:
                pass
            backoff = min(backoff * 2, 30.0)

    async def health_app(self) -> web.Application:
        app = web.Application()

        async def health(_request: web.Request) -> web.Response:
            connected = bool(self.status.get("ready"))
            gateways = self.status.get("gateways") or {}
            body = {
                "ok": True,
                "status": "connected" if connected else "connecting",
                "uptimeSeconds": int(time.time()) - self.started_at,
                "connected": bool(self.status.get("connected")),
                "ready": connected,
                "gateways": {
                    k: {"connected": bool(v.get("connected")), "ready": bool(v.get("ready"))}
                    for k, v in gateways.items()
                },
                "lastHeartbeat": self.status.get("lastHeartbeat"),
                "lastEventAt": self.status.get("lastEventAt"),
                "lastEventType": self.status.get("lastEventType"),
                "kb": self.kb.stats,
                "llm": self.llm.enabled,
                "github": self.settings.has_github,
                "history": self.state.history_stats(),
                "pid": __import__("os").getpid(),
            }
            return web.json_response(body)

        app.router.add_get("/health", health)
        return app

    async def run(self) -> None:
        log.info(
            "starting StepLens QQ bot: app_id=%s sandbox=%s connect_sandbox=%s llm=%s github=%s kb_chunks=%d",
            self.settings.qq_app_id[:4] + "****",
            self.settings.qq_sandbox,
            self.qq_sandbox is not None,
            self.llm.enabled,
            self.settings.has_github,
            self.kb.stats.get("chunks", 0),
        )
        runner: web.AppRunner | None = None
        try:
            app = await self.health_app()
            runner = web.AppRunner(app, access_log=None)
            await runner.setup()
            site = web.TCPSite(runner, self.settings.health_host, self.settings.health_port)
            await site.start()
            log.info("health endpoint listening on http://%s:%d/health", self.settings.health_host, self.settings.health_port)
        except Exception as exc:  # noqa: BLE001
            log.warning("health server disabled: %s", exc)
            runner = None

        tasks = [asyncio.create_task(self.gateway_loop(self.qq, "prod")), asyncio.create_task(self.refresh_kb_loop())]
        if self.qq_sandbox is not None:
            # 稍作错峰，避免生产与沙箱网关同时握手触发 QQ 频率限制。
            async def _sandbox_delayed() -> None:
                try:
                    await asyncio.sleep(3.0)
                except asyncio.CancelledError:
                    return
                await self.gateway_loop(self.qq_sandbox, "sandbox")

            tasks.append(asyncio.create_task(_sandbox_delayed()))
        try:
            await self.stop_event.wait()
        finally:
            for t in tasks:
                t.cancel()
            if runner:
                await runner.cleanup()
            log.info("bot stopped")


async def amain() -> None:
    settings = load_settings()
    setup_logging(settings.log_file)
    if not settings.qq_app_id or not settings.qq_app_secret:
        log.error("QQ_APP_ID / QQ_APP_SECRET not configured; exiting")
        sys.exit(2)
    bot = Bot(settings)

    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, bot.stop_event.set)
        except NotImplementedError:  # pragma: no cover
            pass
    await bot.run()


def main() -> None:
    try:
        asyncio.run(amain())
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()