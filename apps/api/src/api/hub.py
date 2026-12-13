"""Single multiplexed WebSocket/SSE hub with Per-Key Singleflight cache and subscription filtering."""

from __future__ import annotations

import asyncio
import json
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any

from fastapi import WebSocket

from shared_contracts import CanonicalEnvelope


@dataclass
class WsClientSession:
    websocket: WebSocket
    subscriptions: set[str] = field(default_factory=lambda: {"quote:*", "market_status:*"})


class SingleflightCache:
    """Coalesces concurrent identical async fetches to eliminate cache stampedes."""

    def __init__(self) -> None:
        self._locks: dict[str, asyncio.Lock] = {}
        self._values: dict[str, tuple[float, Any]] = {}

    async def get_or_fetch(
        self,
        key: str,
        ttl_sec: float,
        fetcher: Callable[[], Awaitable[Any]],
        *,
        force: bool = False,
    ) -> Any:
        loop = asyncio.get_running_loop()
        now = loop.time()
        if not force and key in self._values:
            exp, cached = self._values[key]
            if now < exp:
                return cached

        lock = self._locks.setdefault(key, asyncio.Lock())
        async with lock:
            now = loop.time()
            if not force and key in self._values:
                exp, cached = self._values[key]
                if now < exp:
                    return cached
            val = await fetcher()
            self._values[key] = (loop.time() + ttl_sec, val)
            return val


class SingleChannelHub:
    """
    Multiplexes all canonical market events (quote/tick/bar/settings) over ONE persistent WS per client,
    with optional SSE fallback queues.
    """

    def __init__(self, *, max_clients: int = 32) -> None:
        self._max_clients = max_clients
        self._ws_clients: dict[int, WsClientSession] = {}
        self._sse_queues: set[asyncio.Queue[dict[str, Any]]] = set()
        self._subscribed_symbols: dict[str, dict[str, str]] = {}

    @property
    def active_client_count(self) -> int:
        return len(self._ws_clients) + len(self._sse_queues)

    def register_symbol(self, symbol: str, market: str = "tse", name: str = "") -> dict[str, str]:
        sym = symbol.strip().upper()
        entry = {"symbol": sym, "market": market.lower(), "name": name}
        self._subscribed_symbols[sym] = entry
        return entry

    def list_subscribed_symbols(self) -> list[dict[str, str]]:
        return list(self._subscribed_symbols.values())

    async def connect_ws(self, ws: WebSocket) -> WsClientSession:
        if len(self._ws_clients) >= self._max_clients:
            await ws.close(code=1013, reason="Max clients reached")
            raise RuntimeError("Max WebSocket clients reached")
        await ws.accept()
        sess = WsClientSession(websocket=ws)
        self._ws_clients[id(ws)] = sess
        return sess

    def disconnect_ws(self, ws: WebSocket) -> None:
        self._ws_clients.pop(id(ws), None)

    def handle_client_control(self, sess: WsClientSession, raw_text: str) -> dict[str, Any]:
        try:
            msg = json.loads(raw_text)
        except json.JSONDecodeError:
            return {"ok": False, "error": "Invalid JSON control frame"}
        action = str(msg.get("action") or "").upper()
        channel = str(msg.get("channel") or "quote").lower()
        symbol = str(msg.get("symbol") or "*").upper()
        key = f"{channel}:{symbol}"
        if action == "SUBSCRIBE":
            sess.subscriptions.add(key)
            if symbol != "*":
                self.register_symbol(symbol, str(msg.get("market") or "tse"))
            return {"ok": True, "action": "SUBSCRIBED", "topic": key}
        if action == "UNSUBSCRIBE":
            sess.subscriptions.discard(key)
            return {"ok": True, "action": "UNSUBSCRIBED", "topic": key}
        if action == "PING":
            return {"ok": True, "action": "PONG"}
        return {"ok": False, "error": f"Unsupported action: {action}"}

    def register_sse(self) -> asyncio.Queue[dict[str, Any]]:
        q: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=128)
        self._sse_queues.add(q)
        return q

    def unregister_sse(self, q: asyncio.Queue[dict[str, Any]]) -> None:
        self._sse_queues.discard(q)

    async def broadcast_envelope(self, env: CanonicalEnvelope) -> None:
        data = env.model_dump(by_alias=True)
        exact_topic = f"{env.channel.value}:{env.symbol}"
        wild_topic = f"{env.channel.value}:*"

        dead_ids: list[int] = []
        for cid, sess in list(self._ws_clients.items()):
            if exact_topic in sess.subscriptions or wild_topic in sess.subscriptions:
                try:
                    await sess.websocket.send_json(data)
                except Exception:
                    dead_ids.append(cid)
        for cid in dead_ids:
            self._ws_clients.pop(cid, None)

        for q in list(self._sse_queues):
            if q.full():
                try:
                    q.get_nowait()
                except asyncio.QueueEmpty:
                    pass
            try:
                q.put_nowait(data)
            except asyncio.QueueFull:
                pass
