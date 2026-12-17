"""Small SQLite-backed state store: message dedup, rate limits, pending issue confirmations."""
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
            conn.execute("CREATE INDEX IF NOT EXISTS idx_rate_user_time ON rate_events(user_id, kind, created_at)")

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