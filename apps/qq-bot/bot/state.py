"""Small SQLite-backed state store: message dedup, rate limits, pending issue confirmations, bounded chat history."""
from __future__ import annotations

import os
import sqlite3
import time
from contextlib import contextmanager
from typing import Any, Iterator


class StateStore:
    def __init__(self, state_dir: str) -> None:
        os.makedirs(state_dir, exist_ok=True)
        self.db_path = os.path.join(state_dir, "bot.sqlite3")
        with self._conn() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS seen_messages (
                    msg_id TEXT PRIMARY KEY,
                    created_at INTEGER NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS rate_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id TEXT NOT NULL,
                    kind TEXT NOT NULL,
                    created_at INTEGER NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS pending_issues (
                    user_id TEXT NOT NULL,
                    created_at INTEGER NOT NULL,
                    title TEXT NOT NULL,
                    body TEXT NOT NULL,
                    labels TEXT NOT NULL,
                    PRIMARY KEY (user_id)
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS chat_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    scope TEXT NOT NULL,
                    msg_id TEXT,
                    author_id TEXT,
                    author_alias TEXT NOT NULL,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    created_at INTEGER NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS chat_members (
                    scope TEXT NOT NULL,
                    user_id TEXT NOT NULL,
                    alias TEXT NOT NULL,
                    PRIMARY KEY (scope, user_id)
                )
                """
            )
            conn.execute("CREATE INDEX IF NOT EXISTS idx_rate_user_time ON rate_events(user_id, kind, created_at)")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_chat_history_scope_time ON chat_history(scope, created_at)")

    @contextmanager
    def _conn(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(self.db_path, timeout=5)
        try:
            yield conn
            conn.commit()
        finally:
            conn.close()

    def seen_before(self, msg_id: str) -> bool:
        if not msg_id:
            return False
        now = int(time.time())
        with self._conn() as conn:
            row = conn.execute("SELECT 1 FROM seen_messages WHERE msg_id = ?", (msg_id,)).fetchone()
            if row:
                return True
            conn.execute("INSERT INTO seen_messages(msg_id, created_at) VALUES(?, ?)", (msg_id, now))
            # Clean entries older than 3 days occasionally.
            if now % 50 == 0:
                conn.execute("DELETE FROM seen_messages WHERE created_at < ?", (now - 259200,))
            return False

    def allow_rate(self, user_id: str, kind: str, per_minute: int, per_day: int) -> bool:
        now = int(time.time())
        with self._conn() as conn:
            minute_count = conn.execute(
                "SELECT COUNT(*) FROM rate_events WHERE user_id=? AND kind=? AND created_at > ?",
                (user_id, kind, now - 60),
            ).fetchone()[0]
            day_count = conn.execute(
                "SELECT COUNT(*) FROM rate_events WHERE user_id=? AND kind=? AND created_at > ?",
                (user_id, kind, now - 86400),
            ).fetchone()[0]
            if minute_count >= per_minute or day_count >= per_day:
                return False
            conn.execute("INSERT INTO rate_events(user_id, kind, created_at) VALUES(?,?,?)", (user_id, kind, now))
            return True

    # ---------------- bounded chat history (context window) ----------------
    def alias_for(self, scope: str, user_id: str, bot_id: str = "") -> str:
        """Stable per-scope display alias used in LLM context (never exposes openid)."""
        uid = (user_id or "").strip()
        if not uid:
            return "群友"
        if bot_id and uid == bot_id:
            return "小步"
        if scope.startswith("c2c:"):
            return "对方"
        with self._conn() as conn:
            row = conn.execute(
                "SELECT alias FROM chat_members WHERE scope=? AND user_id=?", (scope, uid)
            ).fetchone()
            if row:
                return row[0]
            count = conn.execute("SELECT COUNT(*) FROM chat_members WHERE scope=?", (scope,)).fetchone()[0]
            alias = f"群友{int(count) + 1}"
            conn.execute(
                "INSERT OR REPLACE INTO chat_members(scope, user_id, alias) VALUES(?,?,?)",
                (scope, uid, alias),
            )
            return alias

    def add_history(
        self,
        scope: str,
        role: str,
        content: str,
        author_id: str = "",
        author_alias: str = "",
        msg_id: str = "",
        created_at: int | None = None,
        max_keep_per_scope: int = 200,
    ) -> None:
        """Append one message to the local rolling history and enforce a per-scope cap."""
        text = (content or "").strip()
        if not scope or not text:
            return
        if len(text) > 1200:
            text = text[:1200] + "…"
        now = int(time.time()) if created_at is None else int(created_at)
        with self._conn() as conn:
            conn.execute(
                "INSERT INTO chat_history(scope, msg_id, author_id, author_alias, role, content, created_at) "
                "VALUES(?,?,?,?,?,?,?)",
                (scope, msg_id or "", author_id or "", author_alias or ("小步" if role == "bot" else "群友"), role, text, now),
            )
            # Drop rows outside the retention window and keep only the newest N per scope.
            conn.execute(
                "DELETE FROM chat_history WHERE scope=? AND id NOT IN ("
                "SELECT id FROM chat_history WHERE scope=? ORDER BY id DESC LIMIT ?)",
                (scope, scope, max_keep_per_scope),
            )
            if now % 25 == 0:
                conn.execute("DELETE FROM chat_history WHERE created_at < ?", (now - 7 * 86400,))

    def recent_history(
        self,
        scope: str,
        limit: int = 20,
        window_minutes: int = 60,
        now: int | None = None,
    ) -> list[dict[str, Any]]:
        """Recent messages in a scope within [now - window, now], oldest first, bounded by limit."""
        if not scope:
            return []
        limit = max(1, int(limit))
        current = int(time.time()) if now is None else int(now)
        with self._conn() as conn:
            if window_minutes and int(window_minutes) > 0:
                since = current - int(window_minutes) * 60
                rows = conn.execute(
                    "SELECT id, msg_id, author_id, author_alias, role, content, created_at "
                    "FROM chat_history WHERE scope=? AND created_at >= ? ORDER BY id DESC LIMIT ?",
                    (scope, since, limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT id, msg_id, author_id, author_alias, role, content, created_at "
                    "FROM chat_history WHERE scope=? ORDER BY id DESC LIMIT ?",
                    (scope, limit),
                ).fetchall()
        items = [
            {
                "id": r[0],
                "msg_id": r[1],
                "author_id": r[2],
                "author_alias": r[3],
                "role": r[4],
                "content": r[5],
                "created_at": r[6],
            }
            for r in rows
        ]
        items.reverse()
        return items

    def history_stats(self) -> dict[str, int]:
        with self._conn() as conn:
            total = conn.execute("SELECT COUNT(*) FROM chat_history").fetchone()[0]
            scopes = conn.execute("SELECT COUNT(DISTINCT scope) FROM chat_history").fetchone()[0]
        return {"messages": int(total), "scopes": int(scopes)}

    def set_pending_issue(self, user_id: str, title: str, body: str, labels: list[str]) -> None:
        import json

        now = int(time.time())
        with self._conn() as conn:
            conn.execute(
                "INSERT OR REPLACE INTO pending_issues(user_id, created_at, title, body, labels) VALUES(?,?,?,?,?)",
                (user_id, now, title, body, json.dumps(labels, ensure_ascii=False)),
            )

    def get_pending_issue(self, user_id: str, ttl_seconds: int = 600) -> dict[str, Any] | None:
        import json

        with self._conn() as conn:
            row = conn.execute(
                "SELECT created_at, title, body, labels FROM pending_issues WHERE user_id=?", (user_id,)
            ).fetchone()
        if not row:
            return None
        created_at, title, body, labels = row
        if int(time.time()) - int(created_at) > ttl_seconds:
            self.clear_pending_issue(user_id)
            return None
        try:
            label_list = json.loads(labels)
        except Exception:  # noqa: BLE001
            label_list = ["from-qq"]
        return {"created_at": created_at, "title": title, "body": body, "labels": label_list}

    def clear_pending_issue(self, user_id: str) -> None:
        with self._conn() as conn:
            conn.execute("DELETE FROM pending_issues WHERE user_id=?", (user_id,))