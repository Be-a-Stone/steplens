"""QQ official bot API client (REST + WebSocket gateway).

Docs: https://bot.q.qq.com/wiki/develop/api-v2/
- App access token: POST https://bots.qq.com/app/getAppAccessToken
- REST base: https://api.sgroup.qq.com (sandbox: https://sandbox.api.sgroup.qq.com)
- Gateway: GET /gateway returns a wss:// URL; identify with op 2, intents GROUP_AND_C2C_EVENT (1<<25).
"""
from __future__ import annotations

import asyncio
import json
import logging
import time
from dataclasses import dataclass
from typing import Any

import httpx
import websockets

log = logging.getLogger("qq")

# Intents
INTENT_GROUP_AND_C2C_EVENT = 1 << 25


class QQError(Exception):
    pass


@dataclass
class TokenInfo:
    access_token: str
    expires_at: float


class QQClient:
    def __init__(
        self,
        app_id: str,
        app_secret: str,
        api_base: str,
        token_url: str = "https://bots.qq.com/app/getAppAccessToken",
        token_owner: "QQClient | None" = None,
    ) -> None:
        self.app_id = app_id
        self.app_secret = app_secret
        self.api_base = api_base.rstrip("/")
        self.token_url = token_url
        # 多个网关/环境共享同一个 AppAccessToken，避免重复换取触发频率限制。
        self.token_owner = token_owner
        self._token: TokenInfo | None = None
        self._token_lock = asyncio.Lock()
        self._msg_seq: dict[str, int] = {}

    async def get_token(self, force: bool = False) -> str:
        if self.token_owner is not None:
            return await self.token_owner.get_token(force)
        async with self._token_lock:
            now = time.time()
            if not force and self._token and self._token.expires_at - 60 > now:
                return self._token.access_token
            async with httpx.AsyncClient(timeout=15.0) as client:
                r = await client.post(
                    self.token_url,
                    json={"appId": self.app_id, "clientSecret": self.app_secret},
                )
            if r.status_code != 200:
                raise QQError(f"token endpoint HTTP {r.status_code}: {r.text[:160]}")
            data = r.json()
            token = data.get("access_token")
            if not token:
                raise QQError(f"token endpoint returned no access_token: {str(data)[:160]}")
            expires_in = int(data.get("expires_in", 7200) or 7200)
            self._token = TokenInfo(access_token=token, expires_at=now + expires_in)
            log.info("QQ access token refreshed, expires in %ss", expires_in)
            return token

    def headers(self, token: str) -> dict[str, str]:
        return {"Authorization": f"QQBot {token}", "Content-Type": "application/json"}

    async def get_gateway(self) -> str:
        token = await self.get_token()
        async with httpx.AsyncClient(timeout=15.0) as client:
            r = await client.get(f"{self.api_base}/gateway", headers=self.headers(token))
        if r.status_code == 401:
            token = await self.get_token(force=True)
            async with httpx.AsyncClient(timeout=15.0) as client:
                r = await client.get(f"{self.api_base}/gateway", headers=self.headers(token))
        if r.status_code != 200:
            raise QQError(f"gateway HTTP {r.status_code}: {r.text[:160]}")
        return r.json()["url"]

    async def _post_message(self, path: str, content: str, msg_id: str | None = None, msg_seq: int | None = None) -> dict[str, Any]:
        token = await self.get_token()
        payload: dict[str, Any] = {"content": content, "msg_type": 0}
        if msg_seq is not None:
            payload["msg_seq"] = msg_seq
        if msg_id:
            seq = self._msg_seq.get(msg_id, 0) + 1
            self._msg_seq[msg_id] = seq
            if len(self._msg_seq) > 2000:
                # prune oldest insertion-ordered keys
                for key in list(self._msg_seq.keys())[:500]:
                    self._msg_seq.pop(key, None)
            payload["msg_id"] = msg_id
            payload["msg_seq"] = seq
        async with httpx.AsyncClient(timeout=15.0) as client:
            r = await client.post(f"{self.api_base}{path}", headers=self.headers(token), json=payload)
            if r.status_code == 401:
                token = await self.get_token(force=True)
                r = await client.post(f"{self.api_base}{path}", headers=self.headers(token), json=payload)
        if r.status_code not in (200, 201):
            log.error("send message HTTP %s path=%s body=%s", r.status_code, path, r.text[:200])
            raise QQError(f"send message HTTP {r.status_code}: {r.text[:200]}")
        log.info("send message HTTP %s path=%s len=%d", r.status_code, path, len(content))
        try:
            return r.json()
        except Exception:  # noqa: BLE001
            return {}

    async def send_group_message(self, group_openid: str, content: str, msg_id: str | None = None, msg_seq: int | None = None) -> dict[str, Any]:
        return await self._post_message(f"/v2/groups/{group_openid}/messages", content, msg_id, msg_seq)

    async def send_c2c_message(self, user_openid: str, content: str, msg_id: str | None = None, msg_seq: int | None = None) -> dict[str, Any]:
        return await self._post_message(f"/v2/users/{user_openid}/messages", content, msg_id, msg_seq)


async def gateway_session(
    client: QQClient,
    intents: int,
    on_event,
    status: dict[str, Any],
    stop_event: asyncio.Event,
    tag: str = "prod",
) -> None:
    """One WebSocket gateway lifecycle: identify, heartbeat, dispatch events.

    `tag` distinguishes the production gateway from the sandbox gateway so
    both can be connected at once (sandbox groups only deliver events on the
    sandbox gateway).
    Raises on fatal errors; caller handles reconnect/backoff.
    """
    token = await client.get_token()
    gateway_url = await client.get_gateway()
    log.info("[%s] connecting to QQ gateway %s ...", tag, gateway_url.split("?")[0])
    async with websockets.connect(gateway_url, ping_interval=None, ping_timeout=None, close_timeout=5, max_size=8 * 1024 * 1024) as ws:
        heartbeat_task: asyncio.Task | None = None
        last_seq: int | None = None
        try:
            hello_raw = await asyncio.wait_for(ws.recv(), timeout=15)
            hello = json.loads(hello_raw)
            if hello.get("op") != 10:
                raise QQError(f"unexpected gateway hello op={hello.get('op')}")
            interval_ms = int(hello.get("d", {}).get("heartbeat_interval", 30000) or 30000)
            interval = max(5.0, interval_ms / 1000.0)

            identify = {
                "op": 2,
                "d": {
                    "token": f"QQBot {token}",
                    "intents": intents,
                    "shard": [0, 1],
                    "properties": {"$os": "linux", "$browser": "stepslens-qq-bot", "$device": "stepslens-qq-bot"},
                },
            }
            await ws.send(json.dumps(identify))

            async def heartbeat() -> None:
                while True:
                    await asyncio.sleep(interval)
                    try:
                        await ws.send(json.dumps({"op": 1, "d": last_seq}))
                        status["lastHeartbeat"] = int(time.time())
                    except Exception as exc:  # noqa: BLE001
                        log.warning("heartbeat send failed: %s", exc)
                        return

            heartbeat_task = asyncio.create_task(heartbeat())
            status["connected"] = True
            status["gateway"] = gateway_url
            status.setdefault("gateways", {})[tag] = {"connected": True, "ready": False, "url": gateway_url}

            while not stop_event.is_set():
                try:
                    raw = await asyncio.wait_for(ws.recv(), timeout=1.0)
                except asyncio.TimeoutError:
                    continue
                except websockets.ConnectionClosed as exc:  # type: ignore[attr-defined]
                    status["connected"] = False
                    log.warning("[%s] gateway closed: code=%s reason=%s", tag, getattr(exc, "code", "?"), getattr(exc, "reason", ""))
                    return
                try:
                    msg = json.loads(raw)
                except json.JSONDecodeError:
                    log.warning("invalid gateway JSON ignored")
                    continue
                op = msg.get("op")
                if msg.get("s") is not None:
                    last_seq = msg["s"]
                if op == 11:  # heartbeat ack
                    continue
                if op == 16:  # server request to start/resume session (rare)
                    log.info("[%s] gateway op 16 (session resume requested)", tag)
                    continue
                if op == 0:
                    t = msg.get("t")
                    status["lastEventAt"] = int(time.time())
                    status["lastEventType"] = t
                    if t == "READY":
                        session_id = msg.get("d", {}).get("session_id")
                        status["sessionId"] = session_id
                        status["ready"] = True
                        status.setdefault("gateways", {}).setdefault(tag, {})["ready"] = True
                        user = (msg.get("d") or {}).get("user") or {}
                        if user.get("id"):
                            status["botUserId"] = user.get("id")
                        log.info("[%s] gateway READY, session established (bot=%s)", tag, user.get("username", "?"))
                    else:
                        if t not in ("READY",):
                            log.info("[%s] gateway dispatch event=%s", tag, t)
                        msg["_gateway"] = tag
                        asyncio.create_task(on_event(msg))
                elif op == 7:  # reconnect
                    log.info("[%s] gateway asked to reconnect (op 7)", tag)
                    status["connected"] = False
                    return
                elif op == 9:  # invalid session
                    log.info("[%s] gateway invalid session (op 9), will re-identify", tag)
                    status["connected"] = False
                    return
                elif op == 1:  # server request immediate heartbeat
                    await ws.send(json.dumps({"op": 1, "d": last_seq}))
                else:
                    log.debug("unhandled gateway op=%s", op)
        finally:
            status["connected"] = False
            status["ready"] = False
            if isinstance(status.get("gateways"), dict):
                status["gateways"][tag] = {"connected": False, "ready": False, "url": gateway_url}
            if heartbeat_task:
                heartbeat_task.cancel()