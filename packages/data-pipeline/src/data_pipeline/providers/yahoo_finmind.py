"""Yahoo Finance v8 (long history + events + intraday) and FinMind v4 providers."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from shared_contracts import DataSource

from ..http_client import ThrottledHttpClient
from .base import MarketProvider


def to_yahoo_symbol(symbol: str, market: str = "tse") -> str:
    s = symbol.strip().upper()
    if s == "TAIEX":
        return "^TWII"
    if s == "TPEX":
        return "^TWOII"
    if market == "global" or s.startswith("^") or "=" in s or s.endswith("-USD"):
        return s
    if market == "otc":
        return f"{s}.TWO"
    return f"{s}.TW"


class YahooProvider(MarketProvider):
    id = "yahoo"
    source = DataSource.YAHOO

    def __init__(self, http: ThrottledHttpClient) -> None:
        self._http = http

    async def health_check(self) -> bool:
        try:
            bars = await self.fetch_daily_bars("2330", market="tse")
            return len(bars) > 0
        except Exception:
            return False

    def parse_chart_response(
        self, payload: dict[str, Any], *, symbol: str, market: str, timeframe: str = "1D"
    ) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
        result_list = (payload.get("chart") or {}).get("result") or []
        if not result_list:
            return [], []
        res = result_list[0]
        timestamps = res.get("timestamp") or []
        quote_list = (res.get("indicators") or {}).get("quote") or [{}]
        adj_list = (res.get("indicators") or {}).get("adjclose") or [{}]
        q = quote_list[0] if quote_list else {}
        adj_closes = (adj_list[0] if adj_list else {}).get("adjclose") or []

        opens = q.get("open") or []
        highs = q.get("high") or []
        lows = q.get("low") or []
        closes = q.get("close") or []
        vols = q.get("volume") or []

        bars: list[dict[str, Any]] = []
        for idx, ts_sec in enumerate(timestamps):
            if idx >= len(closes):
                break
            o, h, lo, c = opens[idx], highs[idx], lows[idx], closes[idx]
            if o is None or h is None or lo is None or c is None:
                continue
            o_f, h_f, lo_f, c_f = float(o), float(h), float(lo), float(c)
            if not (o_f > 0 and h_f > 0 and lo_f > 0 and c_f > 0):
                continue
            dt = datetime.fromtimestamp(int(ts_sec), tz=UTC)
            adj_c = float(adj_closes[idx]) if idx < len(adj_closes) and adj_closes[idx] is not None else None
            ratio = (adj_c / c_f) if (adj_c is not None and adj_c > 0 and c_f > 0) else None
            bars.append(
                {
                    "symbol": symbol.upper(),
                    "market": market.lower(),
                    "timeframe": timeframe,
                    "ts": int(ts_sec) * 1000,
                    "tradeDate": dt.strftime("%Y-%m-%d"),
                    "open": o_f,
                    "high": max(h_f, o_f, c_f),
                    "low": min(lo_f, o_f, c_f),
                    "close": c_f,
                    "volume": max(0.0, float(vols[idx] or 0.0)),
                    "adjOpen": round(o_f * ratio, 4) if ratio is not None else None,
                    "adjHigh": round(max(h_f, o_f, c_f) * ratio, 4) if ratio is not None else None,
                    "adjLow": round(min(lo_f, o_f, c_f) * ratio, 4) if ratio is not None else None,
                    "adjClose": round(adj_c, 4) if adj_c is not None else None,
                }
            )

        events: list[dict[str, Any]] = []
        ev_block = res.get("events") or {}
        for item in (ev_block.get("dividends") or {}).values():
            dt = datetime.fromtimestamp(int(item["date"]), tz=UTC)
            events.append(
                {
                    "symbol": symbol.upper(),
                    "eventDate": dt.strftime("%Y-%m-%d"),
                    "eventType": "cash_dividend",
                    "cashDiv": float(item.get("amount") or 0.0),
                    "stockDiv": 0.0,
                    "splitRatio": 1.0,
                }
            )
        for item in (ev_block.get("splits") or {}).values():
            dt = datetime.fromtimestamp(int(item["date"]), tz=UTC)
            num = float(item.get("numerator") or 1.0)
            den = float(item.get("denominator") or 1.0)
            events.append(
                {
                    "symbol": symbol.upper(),
                    "eventDate": dt.strftime("%Y-%m-%d"),
                    "eventType": "split",
                    "cashDiv": 0.0,
                    "stockDiv": 0.0,
                    "splitRatio": (num / den) if den > 0 else 1.0,
                }
            )
        return bars, events

    async def fetch_daily_bars(self, symbol: str, market: str = "tse") -> list[dict[str, Any]]:
        y_sym = to_yahoo_symbol(symbol, market)
        url = f"https://query1.finance.yahoo.com/v8/finance/chart/{y_sym}"
        data = await self._http.get_json(
            url,
            params={"range": "5y", "interval": "1d", "events": "div,splits"},
        )
        bars, _ = self.parse_chart_response(data, symbol=symbol, market=market, timeframe="1D")
        return bars


class FinMindProvider(MarketProvider):
    id = "finmind"
    source = DataSource.FINMIND

    def __init__(self, http: ThrottledHttpClient, *, token: str | None = None) -> None:
        self._http = http
        self._token = token

    async def health_check(self) -> bool:
        try:
            data = await self._http.get_json(
                "https://api.finmindtrade.com/api/v4/data",
                params={"dataset": "TaiwanStockPrice", "data_id": "2330", "start_date": "2026-12-01"},
                retries=1,
            )
            return isinstance(data, dict) and data.get("status") == 200
        except Exception:
            return False

    async def fetch_daily_bars(
        self, symbol: str, market: str = "tse", *, start_date: str = "2024-01-01"
    ) -> list[dict[str, Any]]:
        dataset = "TaiwanFuturesDaily" if market == "fut" else "TaiwanStockPrice"
        data_id = "TX" if symbol.upper().startswith("FITX") else symbol.upper()
        params: dict[str, Any] = {"dataset": dataset, "data_id": data_id, "start_date": start_date}
        if self._token:
            params["token"] = self._token
        resp = await self._http.get_json("https://api.finmindtrade.com/api/v4/data", params=params)
        rows = resp.get("data") if isinstance(resp, dict) else []
        out: list[dict[str, Any]] = []
        for r in rows or []:
            d = str(r.get("date") or "")
            o = float(r.get("open") or 0)
            h = float(r.get("max") or r.get("high") or 0)
            lo = float(r.get("min") or r.get("low") or 0)
            c = float(r.get("close") or 0)
            if not (d and o > 0 and h > 0 and lo > 0 and c > 0):
                continue
            dt = datetime.strptime(d[:10], "%Y-%m-%d").replace(tzinfo=UTC)
            out.append(
                {
                    "symbol": symbol.upper(),
                    "market": market.lower(),
                    "timeframe": "1D",
                    "ts": int(dt.timestamp() * 1000),
                    "tradeDate": d[:10],
                    "open": o,
                    "high": max(h, o, c),
                    "low": min(lo, o, c),
                    "close": c,
                    "volume": max(0.0, float(r.get("Trading_Volume") or r.get("volume") or 0.0)),
                }
            )
        return out
