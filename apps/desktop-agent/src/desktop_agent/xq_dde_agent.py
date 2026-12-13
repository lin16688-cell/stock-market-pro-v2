"""Non-elevated Windows XQ DDEML agent pushing live ticks into API Gate 1 over loopback."""

from __future__ import annotations

import asyncio
import logging
import sys
import time
from datetime import datetime
from typing import Any

import httpx

from shared_contracts.market_rules import TW_TZ

from .win32_dde import Win32DDEClient

logger = logging.getLogger("desktop_agent.xq_dde")

XQ_FIELD_ITEMS = (
    ("price", "Price"),
    ("open", "Open"),
    ("high", "High"),
    ("low", "Low"),
    ("prevClose", "PreClose"),
    ("volume", "TotalVolume"),
    ("bidPrice", "Bid"),
    ("askPrice", "Ask"),
)


def to_xq_dde_symbol(symbol: str, market: str = "tse") -> str:
    s = symbol.strip().upper()
    if s == "TAIEX":
        return "TSE.TW"
    if s == "TPEX":
        return "OTC.TW"
    if market == "fut" or "*" in s or s.startswith("FITX"):
        return f"{s}.TF" if not s.endswith(".TF") else s
    if not s.endswith(".TW"):
        return f"{s}.TW"
    return s


def _parse_dde_float(raw: str | None) -> float | None:
    if not raw:
        return None
    s = raw.replace(",", "").strip()
    if not s or s in {"--", "-", "N/A"}:
        return None
    try:
        v = float(s)
        return v if v > 0 else None
    except ValueError:
        return None


class XqDdePushAgent:
    """
    Isolated local Windows desktop agent.
    Connects to XQLite|Quote (or XQ|Quote) under normal user privileges (never /RL HIGHEST),
    polls subscribed symbols, and pushes canonical quote payloads into http://127.0.0.1:8765/api/v2/quotes/ingest.
    """

    def __init__(
        self,
        *,
        api_base_url: str = "http://127.0.0.1:8765",
        services: tuple[str, ...] = ("XQLite", "XQ"),
        poll_interval: float = 1.0,
        auto_snapshot_interval_sec: float = 900.0,
        auto_push_pages_data: bool = False,
    ) -> None:
        self.api_base_url = api_base_url.rstrip("/")
        self.services = services
        self.poll_interval = max(0.3, poll_interval)
        self.auto_snapshot_interval_sec = max(60.0, auto_snapshot_interval_sec)
        self.auto_push_pages_data = auto_push_pages_data
        self._last_snapshot_ts = 0.0
        self._running = False

    def poll_symbol_dde(self, dde: Win32DDEClient, symbol: str, market: str) -> dict[str, Any] | None:
        xq_sym = to_xq_dde_symbol(symbol, market)
        price = _parse_dde_float(dde.request_item(f"{xq_sym}-Price"))
        if price is None:
            return None
        quote: dict[str, Any] = {
            "symbol": symbol.upper(),
            "market": market.lower(),
            "price": price,
            "tradeDate": datetime.now(TW_TZ).strftime("%Y-%m-%d"),
        }
        for key, suffix in XQ_FIELD_ITEMS[1:]:
            val = _parse_dde_float(dde.request_item(f"{xq_sym}-{suffix}"))
            if val is not None:
                quote[key] = val
        return quote

    async def push_quote(self, client: httpx.AsyncClient, quote: dict[str, Any]) -> bool:
        resp = await client.post(
            f"{self.api_base_url}/api/v2/quotes/ingest",
            json={"source": "xq_dde", "exchangeTs": int(time.time() * 1000), "quote": quote},
            timeout=3.0,
        )
        return resp.status_code == 200

    async def run_forever(self) -> None:
        if sys.platform != "win32":
            logger.warning("XQ DDEML is Windows-only; desktop-agent idling on %s", sys.platform)
            return

        self._running = True
        dde = Win32DDEClient()
        logger.info("XQ desktop-agent started (target=%s, services=%s)", self.api_base_url, self.services)
        try:
            async with httpx.AsyncClient() as client:
                while self._running:
                    dde.pump_messages()
                    if not dde.hconv:
                        connected = dde.connect(list(self.services), topic="Quote")
                        if not connected:
                            await asyncio.sleep(3.0)
                            continue
                        logger.info("Connected to XQ DDE service: %s|Quote", dde.service_name)

                    try:
                        sub_r = await client.get(f"{self.api_base_url}/api/v2/quotes/subscribed", timeout=2.0)
                        subs = sub_r.json().get("items", []) if sub_r.status_code == 200 else []
                    except Exception:
                        await asyncio.sleep(2.0)
                        continue

                    if not subs:
                        subs = [
                            {"symbol": "TAIEX", "market": "idx"},
                            {"symbol": "TPEX", "market": "idx"},
                            {"symbol": "FITXN*1", "market": "fut"},
                            {"symbol": "2330", "market": "tse"},
                        ]

                    any_ok = False
                    for entry in subs[:25]:
                        q = self.poll_symbol_dde(dde, str(entry["symbol"]), str(entry.get("market") or "tse"))
                        if q:
                            any_ok = True
                            try:
                                await self.push_quote(client, q)
                            except Exception:
                                pass
                    if not any_ok:
                        dde.disconnect()
                    elif time.monotonic() - self._last_snapshot_ts >= self.auto_snapshot_interval_sec:
                        self._last_snapshot_ts = time.monotonic()
                        try:
                            await client.post(
                                f"{self.api_base_url}/api/v2/snapshot/publish",
                                json={"pushPagesData": self.auto_push_pages_data, "maxSymbols": 80},
                                timeout=60.0,
                            )
                            logger.info("Auto-captured XQ static snapshot successfully.")
                        except Exception as snap_err:
                            logger.debug("Auto-snapshot skipped: %s", snap_err)
                    await asyncio.sleep(self.poll_interval)
        finally:
            dde.close()

    def stop(self) -> None:
        self._running = False


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    agent = XqDdePushAgent(api_base_url=f"http://127.0.0.1:{port}")
    try:
        asyncio.run(agent.run_forever())
    except KeyboardInterrupt:
        agent.stop()
