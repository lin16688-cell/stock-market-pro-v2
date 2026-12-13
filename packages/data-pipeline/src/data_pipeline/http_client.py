"""Async HTTP client with real certifi SSL verification, per-host rate limiting, and exponential backoff."""

from __future__ import annotations

import asyncio
import time
from typing import Any
from urllib.parse import urlparse

import certifi
import httpx

DEFAULT_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "application/json, text/plain, */*",
    "Accept-Language": "zh-TW,zh;q=0.9,en-US;q=0.8,en;q=0.7",
}


class HostRateLimiter:
    """Simple per-host minimum-interval rate limiter to avoid triggering exchange IP bans."""

    def __init__(self, default_interval_sec: float = 0.25) -> None:
        self._default_interval = default_interval_sec
        self._locks: dict[str, asyncio.Lock] = {}
        self._last_ts: dict[str, float] = {}

    async def acquire(self, host: str, interval_sec: float | None = None) -> None:
        lock = self._locks.setdefault(host, asyncio.Lock())
        min_gap = self._default_interval if interval_sec is None else interval_sec
        async with lock:
            now = time.monotonic()
            prev = self._last_ts.get(host, 0.0)
            wait = min_gap - (now - prev)
            if wait > 0:
                await asyncio.sleep(wait)
            self._last_ts[host] = time.monotonic()


class ThrottledHttpClient:
    """Shared httpx.AsyncClient enforcing certifi SSL verification and polite retries."""

    def __init__(
        self,
        *,
        timeout_sec: float = 15.0,
        default_min_interval: float = 0.25,
        verify: bool | str | None = None,
    ) -> None:
        self._verify: bool | str = certifi.where() if verify is None else verify
        self._timeout = httpx.Timeout(timeout_sec)
        self._limiter = HostRateLimiter(default_interval_sec=default_min_interval)
        self._client: httpx.AsyncClient | None = None

    async def _ensure_client(self) -> httpx.AsyncClient:
        if self._client is None or self._client.is_closed:
            self._client = httpx.AsyncClient(
                headers=DEFAULT_HEADERS,
                timeout=self._timeout,
                verify=self._verify,
                follow_redirects=True,
                limits=httpx.Limits(max_connections=32, max_keepalive_connections=16),
            )
        return self._client

    async def close(self) -> None:
        if self._client is not None and not self._client.is_closed:
            await self._client.aclose()

    async def get_json(
        self,
        url: str,
        *,
        params: dict[str, Any] | None = None,
        headers: dict[str, str] | None = None,
        retries: int = 3,
        min_interval: float | None = None,
    ) -> Any:
        text = await self.get_text(
            url, params=params, headers=headers, retries=retries, min_interval=min_interval
        )
        import json

        return json.loads(text)

    async def get_text(
        self,
        url: str,
        *,
        params: dict[str, Any] | None = None,
        headers: dict[str, str] | None = None,
        retries: int = 3,
        min_interval: float | None = None,
    ) -> str:
        resp = await self.get_bytes(
            url, params=params, headers=headers, retries=retries, min_interval=min_interval
        )
        return resp.decode("utf-8", errors="replace")

    async def get_bytes(
        self,
        url: str,
        *,
        params: dict[str, Any] | None = None,
        headers: dict[str, str] | None = None,
        retries: int = 3,
        min_interval: float | None = None,
    ) -> bytes:
        host = urlparse(url).netloc
        client = await self._ensure_client()
        last_err: Exception | None = None
        for attempt in range(max(1, retries)):
            await self._limiter.acquire(host, interval_sec=min_interval)
            try:
                resp = await client.get(url, params=params, headers=headers)
                if resp.status_code == 429 or 500 <= resp.status_code < 600:
                    raise httpx.HTTPStatusError(
                        f"Retryable status {resp.status_code}",
                        request=resp.request,
                        response=resp,
                    )
                resp.raise_for_status()
                return resp.content
            except (TimeoutError, httpx.HTTPError) as err:
                last_err = err
                if attempt + 1 < retries:
                    await asyncio.sleep(0.5 * (2**attempt))
        assert last_err is not None
        raise last_err
