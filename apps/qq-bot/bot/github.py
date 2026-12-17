"""Minimal GitHub REST client for creating and searching issues."""
from __future__ import annotations

import logging
from typing import Any

import httpx

log = logging.getLogger("github")


class GitHubError(Exception):
    pass


class GitHubClient:
    def __init__(self, token: str, repo: str, api_base: str = "https://api.github.com") -> None:
        self.token = token
        self.repo = repo
        self.api_base = api_base.rstrip("/")

    def _headers(self) -> dict[str, str]:
        return {
            "Authorization": f"Bearer {self.token}",
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "StepLens-QQ-Bot",
        }

    async def create_issue(
        self,
        title: str,
        body: str,
        labels: list[str] | None = None,
    ) -> dict[str, Any]:
        if not self.token:
            raise GitHubError("GITHUB_TOKEN 未配置")
        payload: dict[str, Any] = {"title": title[:250], "body": body[:60000]}
        if labels:
            payload["labels"] = labels
        async with httpx.AsyncClient(timeout=20.0) as client:
            r = await client.post(
                f"{self.api_base}/repos/{self.repo}/issues",
                headers=self._headers(),
                json=payload,
            )
        if r.status_code not in (200, 201):
            detail = self._safe_error(r)
            raise GitHubError(f"GitHub API {r.status_code}: {detail}")
        data = r.json()
        log.info("issue created: #%s %s", data.get("number"), data.get("html_url"))
        return data

    async def search_issues(self, query: str, limit: int = 5) -> list[dict[str, Any]]:
        if not self.token:
            return []
        q = f"repo:{self.repo} is:issue {query}".strip()
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                r = await client.get(
                    f"{self.api_base}/search/issues",
                    headers=self._headers(),
                    params={"q": q, "per_page": limit},
                )
            if r.status_code != 200:
                return []
            items = r.json().get("items", [])
            return [
                {
                    "number": item.get("number"),
                    "title": item.get("title"),
                    "html_url": item.get("html_url"),
                }
                for item in items[:limit]
            ]
        except Exception as exc:  # noqa: BLE001
            log.debug("issue search failed: %s", exc)
            return []

    @staticmethod
    def _safe_error(r: httpx.Response) -> str:
        try:
            data = r.json()
            return str(data.get("message", r.text[:200]))
        except Exception:  # noqa: BLE001
            return r.text[:200]