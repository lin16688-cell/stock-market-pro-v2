"""Official TWSE and TPEx providers with real date parsing and OTC chips support."""

from __future__ import annotations

import re
from typing import Any

from shared_contracts import DataSource

from ..http_client import ThrottledHttpClient
from .base import MarketProvider

_NUM_CLEAN_RE = re.compile(r"[,\s]")


def parse_number(val: Any) -> float | None:
    if val is None:
        return None
    if isinstance(val, (int, float)):
        return float(val)
    s = _NUM_CLEAN_RE.sub("", str(val).strip())
    if not s or s in {"--", "-", "N/A", "除息", "除權", "X", "null", "None"}:
        return None
    try:
        return float(s)
    except ValueError:
        return None


def parse_roc_or_iso_date(raw: Any) -> str | None:
    """
    Parse Taiwan ROC or ISO date strings into strict YYYY-MM-DD.
    Supports: '1151211', '115/12/11', '20261211', '2026-12-11', '2026/12/11'.
    Never fabricates today's date when upstream date is absent.
    """
    s = str(raw or "").strip()
    if not s:
        return None
    m_iso = re.match(r"^(\d{4})[-/](\d{1,2})[-/](\d{1,2})", s)
    if m_iso:
        return f"{int(m_iso.group(1)):04d}-{int(m_iso.group(2)):02d}-{int(m_iso.group(3)):02d}"
    m_roc_sep = re.match(r"^(\d{2,3})[-/](\d{1,2})[-/](\d{1,2})", s)
    if m_roc_sep:
        year = int(m_roc_sep.group(1)) + 1911
        return f"{year:04d}-{int(m_roc_sep.group(2)):02d}-{int(m_roc_sep.group(3)):02d}"
    digits = re.sub(r"\D", "", s)
    if len(digits) == 8:
        return f"{digits[0:4]}-{digits[4:6]}-{digits[6:8]}"
    if len(digits) == 7:
        year = int(digits[0:3]) + 1911
        return f"{year:04d}-{digits[3:5]}-{digits[5:7]}"
    return None


class TwseOfficialProvider(MarketProvider):
    """TWSE OpenAPI + MIS official quotes provider."""

    id = "twse_official"
    source = DataSource.TWSE_OFFICIAL

    def __init__(self, http: ThrottledHttpClient) -> None:
        self._http = http

    async def health_check(self) -> bool:
        try:
            data = await self._http.get_json(
                "https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL",
                retries=1,
            )
            return isinstance(data, list) and len(data) > 0
        except Exception:
            return False

    def parse_stock_day_all(self, rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """Parse TWSE STOCK_DAY_ALL using upstream 'Date' field rather than fabricating today."""
        out: list[dict[str, Any]] = []
        for row in rows:
            code = str(row.get("Code") or "").strip().upper()
            if not code:
                continue
            close = parse_number(row.get("ClosingPrice"))
            if close is None or close <= 0:
                continue
            trade_date = parse_roc_or_iso_date(row.get("Date"))
            change = parse_number(row.get("Change"))
            prev_close = round(close - change, 4) if change is not None and (close - change) > 0 else None
            vol_shares = parse_number(row.get("TradeVolume")) or 0.0
            out.append(
                {
                    "symbol": code,
                    "name": str(row.get("Name") or "").strip(),
                    "market": "tse",
                    "price": close,
                    "open": parse_number(row.get("OpeningPrice")),
                    "high": parse_number(row.get("HighestPrice")),
                    "low": parse_number(row.get("LowestPrice")),
                    "prevClose": prev_close,
                    "volume": round(vol_shares / 1000.0, 2),
                    "amount": parse_number(row.get("TradeValue")),
                    "tradeDate": trade_date,
                }
            )
        return out

    async def fetch_market_snapshot(self) -> list[dict[str, Any]]:
        rows = await self._http.get_json("https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL")
        return self.parse_stock_day_all(rows if isinstance(rows, list) else [])

    async def fetch_live_quotes(self, symbols: list[tuple[str, str]]) -> list[dict[str, Any]]:
        """Batch fetch real-time quotes via TWSE MIS official API."""
        ex_ch = "|".join(
            f"{'otc' if m == 'otc' else 'tse'}_{code}.tw" for code, m in symbols if m in ("tse", "otc")
        )
        if not ex_ch:
            return []
        url = "https://mis.twse.com.tw/stock/api/getStockInfo.jsp"
        data = await self._http.get_json(url, params={"ex_ch": ex_ch, "json": "1", "delay": "0"})
        msgs = data.get("msgArray") if isinstance(data, dict) else []
        out: list[dict[str, Any]] = []
        for m in msgs or []:
            code = str(m.get("c") or "").strip().upper()
            price = parse_number(m.get("z")) or parse_number(m.get("y"))
            if not code or price is None or price <= 0:
                continue
            out.append(
                {
                    "symbol": code,
                    "market": "otc" if str(m.get("ex") or "").lower() == "otc" else "tse",
                    "price": price,
                    "open": parse_number(m.get("o")),
                    "high": parse_number(m.get("h")),
                    "low": parse_number(m.get("l")),
                    "prevClose": parse_number(m.get("y")),
                    "volume": parse_number(m.get("v")) or 0.0,
                    "tradeDate": parse_roc_or_iso_date(m.get("d")),
                }
            )
        return out


class TpexOfficialProvider(MarketProvider):
    """TPEx OpenAPI quotes + OTC institutional/margin provider (fixing v1 missing OTC chips)."""

    id = "tpex_official"
    source = DataSource.TPEX_OFFICIAL

    def __init__(self, http: ThrottledHttpClient) -> None:
        self._http = http

    async def health_check(self) -> bool:
        try:
            data = await self._http.get_json(
                "https://www.tpex.org.tw/openapi/v1/tpex_mainboard_quotes",
                retries=1,
            )
            return isinstance(data, list) and len(data) > 0
        except Exception:
            return False

    def parse_mainboard_quotes(self, rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        for row in rows:
            code = str(row.get("SecuritiesCompanyCode") or "").strip().upper()
            close = parse_number(row.get("Close"))
            if not code or close is None or close <= 0:
                continue
            trade_date = parse_roc_or_iso_date(row.get("Date"))
            change = parse_number(row.get("Change"))
            prev_close = round(close - change, 4) if change is not None and (close - change) > 0 else None
            vol_shares = parse_number(row.get("TradingShares")) or 0.0
            out.append(
                {
                    "symbol": code,
                    "name": str(row.get("CompanyName") or "").strip(),
                    "market": "otc",
                    "price": close,
                    "open": parse_number(row.get("Open")),
                    "high": parse_number(row.get("High")),
                    "low": parse_number(row.get("Low")),
                    "prevClose": prev_close,
                    "volume": round(vol_shares / 1000.0, 2),
                    "amount": parse_number(row.get("TransactionAmount")),
                    "tradeDate": trade_date,
                }
            )
        return out

    async def fetch_market_snapshot(self) -> list[dict[str, Any]]:
        rows = await self._http.get_json("https://www.tpex.org.tw/openapi/v1/tpex_mainboard_quotes")
        return self.parse_mainboard_quotes(rows if isinstance(rows, list) else [])

    async def fetch_otc_institutional_by_date(self, roc_date: str) -> list[dict[str, Any]]:
        """Fetch TPEx three-institution net buy/sell for a ROC date (e.g. '115/12/11')."""
        url = "https://www.tpex.org.tw/web/stock/3insti/daily_trade/3itrade_hedge_result.php"
        data = await self._http.get_json(
            url, params={"l": "zh-tw", "o": "json", "se": "EW", "t": "D", "d": roc_date}
        )
        iso_date = parse_roc_or_iso_date(roc_date)
        rows = data.get("aaData") if isinstance(data, dict) else []
        out: list[dict[str, Any]] = []
        for r in rows or []:
            if not isinstance(r, list) or len(r) < 16:
                continue
            code = str(r[0]).strip().upper()
            if not code:
                continue
            out.append(
                {
                    "symbol": code,
                    "market": "otc",
                    "tradeDate": iso_date or roc_date,
                    "foreignNet": round((parse_number(r[10]) or 0.0) / 1000.0, 2),
                    "trustNet": round((parse_number(r[13]) or 0.0) / 1000.0, 2),
                    "dealerNet": round((parse_number(r[14]) or 0.0) / 1000.0, 2),
                }
            )
        return out
