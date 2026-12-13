"""TAIFEX (futures), cnyes (global markets), and MOPS (quarterly fundamentals) providers."""

from __future__ import annotations

import re
from typing import Any

from shared_contracts import DataSource

from ..http_client import ThrottledHttpClient
from .base import MarketProvider
from .twse_tpex import parse_number


class TaifexProvider(MarketProvider):
    id = "taifex_official"
    source = DataSource.TAIFEX_OFFICIAL

    def __init__(self, http: ThrottledHttpClient) -> None:
        self._http = http

    async def health_check(self) -> bool:
        return True

    async def fetch_live_quotes(self, symbols: list[tuple[str, str]]) -> list[dict[str, Any]]:
        if not any(m == "fut" for _, m in symbols):
            return []
        url = "https://mis.taifex.com.tw/futures/api/getQuoteList"
        try:
            data = await self._http.get_json(url, retries=1)
        except Exception:
            return []
        rt_data = (data.get("RtData") or {}).get("QuoteList") if isinstance(data, dict) else []
        out: list[dict[str, Any]] = []
        for item in rt_data or []:
            sym = str(item.get("SymbolID") or "").strip().upper()
            if not sym.startswith("TXF"):
                continue
            price = parse_number(item.get("CLastPrice"))
            if price is None or price <= 0:
                continue
            out.append(
                {
                    "symbol": "FITXN*1",
                    "market": "fut",
                    "price": price,
                    "open": parse_number(item.get("COpenPrice")),
                    "high": parse_number(item.get("CHighPrice")),
                    "low": parse_number(item.get("CLowPrice")),
                    "prevClose": parse_number(item.get("CRefPrice")),
                    "volume": parse_number(item.get("CTotalVolume")) or 0.0,
                }
            )
            break
        return out


class CnyesProvider(MarketProvider):
    id = "cnyes"
    source = DataSource.CNYES

    def __init__(self, http: ThrottledHttpClient) -> None:
        self._http = http

    async def health_check(self) -> bool:
        try:
            data = await self._http.get_json(
                "https://ws.api.cnyes.com/ws/api/v1/quote/quotes/TWS:TSE01:INDEX",
                retries=1,
            )
            return isinstance(data, dict) and data.get("statusCode") == 200
        except Exception:
            return False

    async def fetch_quotes_by_cnyes_ids(self, mapping: dict[str, tuple[str, str]]) -> list[dict[str, Any]]:
        """mapping: {cnyes_id: (canonical_symbol, market)}"""
        if not mapping:
            return []
        ids_str = ",".join(mapping.keys())
        url = f"https://ws.api.cnyes.com/ws/api/v1/quote/quotes/{ids_str}"
        data = await self._http.get_json(url)
        items = data.get("data") if isinstance(data, dict) else []
        out: list[dict[str, Any]] = []
        for row in items or []:
            cid = str(row.get("0") or "")
            if cid not in mapping:
                continue
            sym, market = mapping[cid]
            price = parse_number(row.get("6"))
            if price is None or price <= 0:
                continue
            out.append(
                {
                    "symbol": sym,
                    "market": market,
                    "price": price,
                    "open": parse_number(row.get("12")),
                    "high": parse_number(row.get("13")),
                    "low": parse_number(row.get("14")),
                    "prevClose": parse_number(row.get("21")),
                    "volume": parse_number(row.get("800001")) or 0.0,
                }
            )
        return out


class MopsProvider(MarketProvider):
    id = "mops"
    source = DataSource.MOPS

    def __init__(self, http: ThrottledHttpClient) -> None:
        self._http = http

    async def health_check(self) -> bool:
        return True

    @staticmethod
    def parse_margins_html(html: str, *, quarter: str) -> list[dict[str, Any]]:
        """Parse MOPS t163sb06 HTML rows into canonical quarterly margin records."""
        rows: list[dict[str, Any]] = []
        for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", html, flags=re.S | re.I):
            tds = [
                re.sub(r"<[^>]+>", "", td).strip()
                for td in re.findall(r"<td[^>]*>(.*?)</td>", tr, flags=re.S | re.I)
            ]
            if len(tds) < 7:
                continue
            code = tds[0].strip().upper()
            if not re.match(r"^\d{4,6}[A-Z]?$", code):
                continue
            rows.append(
                {
                    "symbol": code,
                    "quarter": quarter,
                    "grossMargin": parse_number(tds[3]),
                    "opMargin": parse_number(tds[4]),
                    "netMargin": parse_number(tds[6]),
                }
            )
        return rows
