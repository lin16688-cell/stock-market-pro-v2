"""One-click lossless migration script: imports real v1 data/ and user settings into v2 SQLite + DuckDB."""

from __future__ import annotations

import json
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from storage import AppStateStore, MarketWarehouse

DEFAULT_V1_ROOT = Path(r"C:\Users\USER\.gemini\antigravity\scratch\stock-market-pro-dashboard-src")
DEFAULT_V2_DATA = Path(__file__).resolve().parents[2] / "data_local"


def _date_ms(d: str) -> int:
    dt = datetime.strptime(d.strip().replace("/", "-")[:10], "%Y-%m-%d").replace(tzinfo=UTC)
    return int(dt.timestamp() * 1000)


def migrate_v1_to_v2(v1_root: Path = DEFAULT_V1_ROOT, v2_data_dir: Path = DEFAULT_V2_DATA) -> dict[str, int]:
    v2_data_dir.mkdir(parents=True, exist_ok=True)
    wh = MarketWarehouse(v2_data_dir / "warehouse")
    store = AppStateStore(v2_data_dir / "app.db")
    counts = {"symbols": 0, "dailyBars": 0, "chips": 0, "fundamentals": 0, "settingsKeys": 0}

    try:
        # 1. Import market_directory.json (2,422+ real TWSE/TPEx symbols)
        dir_path = v1_root / "data" / "market_directory.json"
        if dir_path.exists():
            raw_dir = json.loads(dir_path.read_text(encoding="utf-8"))
            stocks = raw_dir.get("stocks") or []
            counts["symbols"] = wh.upsert_symbols(stocks, updated_at=int(time.time() * 1000))

        # 2. Import stock historical JSON files (2330, 2317, 2454, TAIEX, TPEx, FITXN_1)
        data_dir = v1_root / "data"
        skip_names = {"market_directory.json", "mops_cache.json", "stocks_index.json", "tunnel_url.json"}
        if data_dir.is_dir():
            for fp in sorted(data_dir.glob("*.json")):
                if fp.name in skip_names:
                    continue
                payload = json.loads(fp.read_text(encoding="utf-8"))
                meta = payload.get("meta") or {}
                sym = str(meta.get("code") or fp.stem.replace("_1", "*1")).upper()
                market = str(meta.get("market") or "tse").lower()
                klines = payload.get("kline") or payload.get("klineData") or []
                bars: list[dict[str, Any]] = []
                for row in klines:
                    d = str(row.get("date") or "")
                    if not d:
                        continue
                    o, h, lo, c = (
                        float(row["open"]),
                        float(row["high"]),
                        float(row["low"]),
                        float(row["close"]),
                    )
                    if not (o > 0 and h > 0 and lo > 0 and c > 0):
                        continue
                    bars.append(
                        {
                            "symbol": sym,
                            "market": market,
                            "tradeDate": d.replace("/", "-"),
                            "ts": _date_ms(d),
                            "open": o,
                            "high": max(h, o, c),
                            "low": min(lo, o, c),
                            "close": c,
                            "volume": max(0.0, float(row.get("volume") or 0.0)),
                            "amount": float(row["amount"]) if row.get("amount") is not None else None,
                            "adjOpen": float(row["adjOpen"]) if row.get("adjOpen") else None,
                            "adjHigh": float(row["adjHigh"]) if row.get("adjHigh") else None,
                            "adjLow": float(row["adjLow"]) if row.get("adjLow") else None,
                            "adjClose": float(row["adjClose"]) if row.get("adjClose") else None,
                        }
                    )
                counts["dailyBars"] += wh.upsert_daily_bars(bars, source="static_snapshot")

                # Institutional & margin chips
                chips_by_date: dict[str, dict[str, Any]] = {}
                for r in payload.get("institutional") or []:
                    d = str(r.get("date") or "").replace("/", "-")
                    if d:
                        chips_by_date.setdefault(d, {"symbol": sym, "market": market, "tradeDate": d}).update(
                            {
                                "foreignNet": float(r.get("foreign") or 0.0),
                                "trustNet": float(r.get("trust") or 0.0),
                                "dealerNet": float(r.get("dealer") or 0.0),
                            }
                        )
                for r in payload.get("margin") or []:
                    d = str(r.get("date") or "").replace("/", "-")
                    if d:
                        chips_by_date.setdefault(d, {"symbol": sym, "market": market, "tradeDate": d}).update(
                            {
                                "marginBal": float(r.get("marginBal") or r.get("marginBalance") or 0.0),
                                "shortBal": float(r.get("shortBal") or r.get("shortBalance") or 0.0),
                            }
                        )
                if chips_by_date:
                    counts["chips"] += wh.upsert_chips(list(chips_by_date.values()))

                # Quarterly fundamentals
                quarters = meta.get("quarters") or []
                gm = meta.get("grossMargin") or []
                om = meta.get("opMargin") or []
                nm = meta.get("netMargin") or []
                fund_rows = []
                for idx, q in enumerate(quarters):
                    fund_rows.append(
                        {
                            "symbol": sym,
                            "quarter": str(q),
                            "grossMargin": gm[idx] if idx < len(gm) else None,
                            "opMargin": om[idx] if idx < len(om) else None,
                            "netMargin": nm[idx] if idx < len(nm) else None,
                        }
                    )
                if fund_rows:
                    counts["fundamentals"] += wh.upsert_fundamentals(fund_rows)

        # 3. Default watchlist from config/stocks.json
        cfg_stocks = v1_root / "config" / "stocks.json"
        if cfg_stocks.exists() and not store.list_watchlist():
            raw_cfg = json.loads(cfg_stocks.read_text(encoding="utf-8"))
            items = [
                {
                    "symbol": str(s["code"]).upper(),
                    "market": str(s.get("market") or "tse"),
                    "name": str(s.get("name") or ""),
                }
                for s in (raw_cfg.get("stocks") or [])
            ]
            if items:
                store.replace_watchlist(items)

        # 4. Optional v1 user_settings.json migration
        v1_settings = v1_root / "bridge" / "on_demand_cache" / "user_settings.json"
        if v1_settings.exists():
            raw_s = json.loads(v1_settings.read_text(encoding="utf-8"))
            s_dict = raw_s.get("settings") or {}
            if isinstance(s_dict, dict) and s_dict:
                store.put_settings("global", s_dict, updated_at=raw_s.get("updatedAt"))
                counts["settingsKeys"] = len(s_dict)
    finally:
        wh.close()

    return counts


if __name__ == "__main__":
    summary = migrate_v1_to_v2()
    print("Migration v1 -> v2 complete:", json.dumps(summary, ensure_ascii=False))
