"""Generate static real-data Pages bootstrap snapshot during CI deploy (never committed to main)."""

from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path
from typing import Any

from api.market_catalog import GLOBAL_CATEGORY_LABELS, GLOBAL_QUOTES_CATALOG, SPECIAL_RANKING_TABS
from data_pipeline import MarketGateway
from quant_engine import QuantEngine, scan_universe
from shared_contracts import DataSource
from shared_contracts.market_rules import TW_TZ

ROOT = Path(__file__).resolve().parents[2]
GOLDEN_PATH = ROOT / "tests" / "golden" / "fixtures" / "real_market_samples.json"
OUT_PATH = ROOT / "apps" / "web" / "public" / "snapshot" / "bootstrap.json"

NAMES = {
    "2330": ("台積電", "tse", "上市 · 半導體"),
    "TAIEX": ("加權指數", "idx", "指數"),
    "TPEX": ("櫃買指數", "idx", "指數"),
    "FITXN*1": ("台指期近全", "fut", "期貨"),
}


def main() -> None:
    raw = json.loads(GOLDEN_PATH.read_text(encoding="utf-8"))
    quant = QuantEngine()
    gw = MarketGateway()

    bars_by_sym: dict[str, list[dict[str, Any]]] = {}
    by_symbol: dict[str, Any] = {}
    symbols_dir: list[dict[str, str]] = []

    for orig_sym, entry in raw["symbols"].items():
        sym = orig_sym.upper()
        bars = entry["bars"]
        bars_by_sym[sym] = bars
        name, mkt, sec = NAMES.get(sym, (sym, entry["market"], ""))
        symbols_dir.append({"symbol": sym, "name": name, "market": mkt, "sector": sec, "enName": sym})

        last = bars[-1]
        prev = bars[-2] if len(bars) >= 2 else last
        gw.ingest_quote(
            {
                "symbol": sym,
                "market": mkt,
                "price": last["close"],
                "open": last["open"],
                "high": last["high"],
                "low": last["low"],
                "prevClose": prev["close"],
                "volume": last["volume"],
                "amount": last.get("amount"),
                "tradeDate": last["tradeDate"],
            },
            source=DataSource.STATIC_SNAPSHOT,
            exchange_ts=int(last["ts"]),
        )
        by_symbol[sym] = {
            "symbol": sym,
            "market": mkt,
            "timeframe": "1D",
            "adj": True,
            "count": len(bars),
            "bars": bars,
            "chips": [],
            "fundamentals": [],
            "latestQuote": gw.snapshot_quotes().get(sym),
            "indicators": quant.compute(bars, adj=True),
            "aiDiagnosis": quant.evaluate_ai_score(bars, adj=True),
        }

    screener = scan_universe(bars_by_sym, mode="all", engine=quant)
    snap_quotes = gw.snapshot_quotes()
    special_items = []
    for sym, bars in bars_by_sym.items():
        last, prev = bars[-1], bars[-2]
        chg_pct = round(((last["close"] - prev["close"]) / prev["close"]) * 100.0, 2)
        special_items.append(
            {
                "symbol": sym,
                "name": NAMES.get(sym, (sym, "", ""))[0],
                "market": last["market"],
                "price": last["close"],
                "changePct": chg_pct,
                "volume": last["volume"],
            }
        )
    special_items.sort(key=lambda x: float(x["volume"]), reverse=True)

    bull_cnt = sum(1 for x in screener["items"] if x["aiScore"] > 0)
    bear_cnt = sum(1 for x in screener["items"] if x["aiScore"] < 0)
    tot = max(1, len(screener["items"]))

    payload = {
        "generatedAt": datetime.now(TW_TZ).isoformat(),
        "health": {
            "status": "ok",
            "version": "2.0.0-alpha.0",
            "server_time": datetime.now(TW_TZ).isoformat(),
            "architecture": "github-pages-static-snapshot",
            "active_clients": 0,
            "indicator_plugins": quant.registry.list_ids(),
            "warehouse": {
                "dailyBars": sum(len(b) for b in bars_by_sym.values()),
                "symbolsWithBars": len(bars_by_sym),
                "directorySymbols": len(symbols_dir),
            },
            "gateway": gw.health_report(),
        },
        "symbols": symbols_dir,
        "watchlist": [
            {"symbol": s["symbol"], "market": s["market"], "name": s["name"]} for s in symbols_dir[:3]
        ],
        "quotes": snap_quotes,
        "bySymbol": by_symbol,
        "screener": screener,
        "specialRankings": {
            "tab": "byVol",
            "tabs": SPECIAL_RANKING_TABS,
            "count": len(special_items),
            "items": special_items,
        },
        "globalQuotes": {
            "categories": GLOBAL_CATEGORY_LABELS,
            "selectedCategory": "global_stocks",
            "count": len(GLOBAL_QUOTES_CATALOG),
            "items": [g for g in GLOBAL_QUOTES_CATALOG if g["category"] == "global_stocks"],
        },
        "investmentReport": {
            "benchmarks": {
                k: {
                    "symbol": k,
                    "close": by_symbol[k]["bars"][-1]["close"],
                    **by_symbol[k]["aiDiagnosis"],
                }
                for k in ("TAIEX", "TPEX", "FITXN*1")
                if k in by_symbol
            },
            "breadth": {
                "total": len(screener["items"]),
                "bullCount": bull_cnt,
                "bearCount": bear_cnt,
                "neutralCount": len(screener["items"]) - bull_cnt - bear_cnt,
                "bullPct": round(bull_cnt / tot * 100.0, 1),
                "bearPct": round(bear_cnt / tot * 100.0, 1),
            },
            "bullTop30": [x for x in screener["items"] if x["aiScore"] > 0],
            "bearTop30": [x for x in screener["items"] if x["aiScore"] < 0],
        },
    }

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote GitHub Pages snapshot to {OUT_PATH} ({OUT_PATH.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
