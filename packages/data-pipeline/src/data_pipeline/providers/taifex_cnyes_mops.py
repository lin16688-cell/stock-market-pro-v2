"""TAIFEX (futures), cnyes (global markets), and MOPS (quarterly fundamentals) providers."""

from __future__ import annotations

import csv
import io
import re
import zipfile
from datetime import datetime, timedelta
from typing import Any

from shared_contracts import DataSource
from shared_contracts.market_rules import TW_TZ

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

    @staticmethod
    def parse_daily_zip_to_1m_bars(zip_bytes: bytes, *, contract: str = "TX") -> list[dict[str, Any]]:
        """
        Parse official TAIFEX Daily_YYYY_MM_DD.zip (CP950 CSV) into 1-minute canonical OHLCV bars.
        Auto-selects the highest-volume front-month contract and divides double-counted tick qty by 2.
        """
        buckets: dict[tuple[str, str], dict[str, Any]] = {}
        vol_by_month: dict[str, int] = {}
        raw_rows: list[tuple[str, str, str, float, int]] = []

        with zipfile.ZipFile(io.BytesIO(zip_bytes)) as zf:
            csv_names = [n for n in zf.namelist() if n.lower().endswith(".csv") or n.lower().endswith(".rpt")]
            if not csv_names:
                return []
            text = zf.read(csv_names[0]).decode("cp950", errors="replace")

        reader = csv.reader(io.StringIO(text))
        for row in reader:
            if len(row) < 6:
                continue
            prod = row[1].strip().upper()
            if prod != contract.upper():
                continue
            month = row[2].strip()
            if "/" in month:
                continue  # skip spread contracts
            tdate = row[0].strip()
            ttime = row[3].strip().zfill(6)
            price = parse_number(row[4])
            qty = parse_number(row[5])
            if price is None or price <= 0 or qty is None or qty <= 0:
                continue
            single_qty = max(1, int(round(qty / 2.0)))
            vol_by_month[month] = vol_by_month.get(month, 0) + single_qty
            raw_rows.append((tdate, month, ttime, price, single_qty))

        if not vol_by_month:
            return []
        front_month = max(vol_by_month, key=lambda m: vol_by_month[m])

        for tdate, month, ttime, price, qty in raw_rows:
            if month != front_month or len(tdate) != 8:
                continue
            iso_date = f"{tdate[:4]}-{tdate[4:6]}-{tdate[6:8]}"
            hhmm = f"{ttime[:2]}:{ttime[2:4]}"
            key = (iso_date, hhmm)
            b = buckets.get(key)
            if b is None:
                dt = datetime.strptime(f"{iso_date} {hhmm}", "%Y-%m-%d %H:%M").replace(tzinfo=TW_TZ)
                hh_int = int(ttime[:2])
                session = "night" if (hh_int >= 15 or hh_int < 6) else "day"
                buckets[key] = {
                    "symbol": "FITXN*1",
                    "market": "fut",
                    "timeframe": "1m",
                    "tradeDate": iso_date,
                    "ts": int(dt.timestamp() * 1000),
                    "open": price,
                    "high": price,
                    "low": price,
                    "close": price,
                    "volume": float(qty),
                    "session": session,
                }
            else:
                b["high"] = max(float(b["high"]), price)
                b["low"] = min(float(b["low"]), price)
                b["close"] = price
                b["volume"] = float(b["volume"]) + qty

        return sorted(buckets.values(), key=lambda x: int(x["ts"]))

    async def fetch_45d_1m_bars(self, days: int = 45) -> list[dict[str, Any]]:
        """Download recent TAIFEX Daily ZIP files (skipping weekends/missing days)."""
        today = datetime.now(TW_TZ).date()
        all_bars: list[dict[str, Any]] = []
        for offset in range(days, 0, -1):
            d = today - timedelta(days=offset)
            if d.weekday() >= 5:
                continue
            url = f"https://www.taifex.com.tw/file/taifex/Dailydownload/Dailydownload/Daily_{d.strftime('%Y_%m_%d')}.zip"
            try:
                raw = await self._http.get_bytes(url, retries=1)
                if raw and raw[:2] == b"PK":
                    all_bars.extend(self.parse_daily_zip_to_1m_bars(raw))
            except Exception:
                continue
        return all_bars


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
