"""Runtime configuration loaded from environment variables only.

Secrets must never be logged or committed. The systemd unit provides them via
`EnvironmentFile=/etc/stepslens-qq-bot/bot.env` (mode 600).
"""
from __future__ import annotations

import os
from dataclasses import dataclass, field


def _env(name: str, default: str = "") -> str:
    return os.environ.get(name, default).strip()


def _env_int(name: str, default: int) -> int:
    try:
        return int(_env(name) or default)
    except ValueError:
        return default


def _env_float(name: str, default: float) -> float:
    try:
        return float(_env(name) or default)
    except ValueError:
        return default


@dataclass(frozen=True)
class Settings:
    qq_app_id: str
    qq_app_secret: str
    qq_sandbox: bool = False
    qq_use_ws: bool = True
    # 同时连接 sandbox 网关：沙箱群消息只在 sandbox 网关推送。
    qq_connect_sandbox: bool = True

    github_token: str = ""
    github_repo: str = "Be-a-Stone/steplens"
    github_api_base: str = "https://api.github.com"
    raw_repo_base: str = "https://raw.githubusercontent.com/Be-a-Stone/steplens/main"

    llm_api_key: str = ""
    llm_base_url: str = "https://api.deepseek.com"
    llm_model: str = "deepseek-chat"
    llm_timeout: float = 45.0

    allowed_groups: tuple[str, ...] = field(default_factory=tuple)
    admin_openids: tuple[str, ...] = field(default_factory=tuple)

    kb_refresh_hours: float = 6.0
    state_dir: str = "/var/lib/stepslens-qq-bot"
    log_file: str = "/var/log/stepslens-qq-bot/app.log"
    health_port: int = 18757
    health_host: str = "127.0.0.1"

    rate_limit_per_minute: int = 5
    rate_limit_per_day: int = 80
    issue_limit_per_day: int = 5

    # 上下文窗口：仅保存在本机 SQLite，不调用 QQ 历史消息接口（官方机器人无此接口）。
    history_limit: int = 24
    history_window_minutes: int = 120
    history_max_keep: int = 200

    @property
    def qq_api_base(self) -> str:
        return "https://sandbox.api.sgroup.qq.com" if self.qq_sandbox else "https://api.sgroup.qq.com"

    @property
    def token_url(self) -> str:
        return "https://bots.qq.com/app/getAppAccessToken"

    @property
    def has_llm(self) -> bool:
        return bool(self.llm_api_key)

    @property
    def has_github(self) -> bool:
        return bool(self.github_token)


def load_settings() -> Settings:
    def _list(name: str) -> tuple[str, ...]:
        raw = _env(name)
        if not raw:
            return ()
        return tuple(part.strip() for part in raw.replace(";", ",").split(",") if part.strip())

    return Settings(
        qq_app_id=_env("QQ_APP_ID") or _env("QQ_BOT_ID"),
        qq_app_secret=_env("QQ_APP_SECRET"),
        qq_sandbox=_env("QQ_SANDBOX", "0") in ("1", "true", "True", "yes"),
        qq_use_ws=_env("QQ_USE_WS", "1") not in ("0", "false", "False", "no"),
        qq_connect_sandbox=_env("QQ_CONNECT_SANDBOX", "1") not in ("0", "false", "False", "no"),
        github_token=_env("GITHUB_TOKEN"),
        github_repo=_env("GITHUB_REPO", "Be-a-Stone/steplens") or "Be-a-Stone/steplens",
        github_api_base=_env("GITHUB_API_BASE", "https://api.github.com") or "https://api.github.com",
        raw_repo_base=_env("STEPLENS_RAW_BASE", "https://raw.githubusercontent.com/Be-a-Stone/steplens/main")
        or "https://raw.githubusercontent.com/Be-a-Stone/steplens/main",
        llm_api_key=_env("LLM_API_KEY"),
        llm_base_url=(_env("LLM_BASE_URL", "https://api.deepseek.com") or "https://api.deepseek.com").rstrip("/"),
        llm_model=_env("LLM_MODEL", "deepseek-chat") or "deepseek-chat",
        llm_timeout=_env_float("LLM_TIMEOUT", 45.0),
        allowed_groups=_list("ALLOWED_GROUP_OPENIDS"),
        admin_openids=_list("ADMIN_OPENIDS"),
        kb_refresh_hours=_env_float("KB_REFRESH_HOURS", 6.0),
        state_dir=_env("STATE_DIR", "/var/lib/stepslens-qq-bot") or "/var/lib/stepslens-qq-bot",
        log_file=_env("LOG_FILE", "/var/log/stepslens-qq-bot/app.log") or "/var/log/stepslens-qq-bot/app.log",
        health_port=_env_int("HEALTH_PORT", 18757),
        health_host=_env("HEALTH_HOST", "127.0.0.1") or "127.0.0.1",
        rate_limit_per_minute=_env_int("RATE_LIMIT_PER_MINUTE", 5),
        rate_limit_per_day=_env_int("RATE_LIMIT_PER_DAY", 80),
        issue_limit_per_day=_env_int("ISSUE_LIMIT_PER_DAY", 5),
        history_limit=max(1, min(60, _env_int("HISTORY_LIMIT", 24))),
        history_window_minutes=max(0, _env_int("HISTORY_WINDOW_MINUTES", 120)),
        history_max_keep=max(20, _env_int("HISTORY_MAX_KEEP", 200)),
    )