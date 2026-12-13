"""
XQ-First Static Snapshot Publisher (runs on Taiwan local host, never scrapes TWSE/TPEx from overseas CI).

Outputs split, fast-loading static JSON files into `apps/web/public/snapshot/`:
  - manifest.json          : freshness metadata + available pre-cached symbols
  - market_directory.json  : full 2,400+ TW symbol directory (~35 KB gzipped)
  - bootstrap.json         : lightweight startup state (health, quotes, screener, rankings, report)
  - bars/<SYMBOL>.json     : per-symbol real OHLCV + chips + fundamentals (loaded on-demand)

Optional `--push-pages-data` pushes ONLY the `snapshot/` tree to a dedicated `pages-data` branch
without polluting `main` commit history.
"""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import tempfile
from datetime import datetime
from pathlib import Path
from typing import Any

from api.market_catalog import (
    GLOBAL_CATEGORY_LABELS,
    GLOBAL_QUOTES_CATALOG,
    SPECIAL_RANKING_TABS,
    build_investment_report,
    build_special_rankings,
)
from data_pipeline import MarketGateway
from quant_engine import QuantEngine, scan_universe
from shared_contracts import DataSource
from shared_contracts.market_rules import TW_TZ
from storage import AppStateStore, MarketWarehouse

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_DATA_DIR = ROOT / "data_local"
GOLDEN_PATH = ROOT / "tests" / "golden" / "fixtures" / "real_market_samples.json"
DEFAULT_OUT_DIR = ROOT / "apps" / "web" / "public" / "snapshot"

CORE_SYMBOLS = ["2330", "2317", "2454", "2308", "2881", "2882", "0050", "0056", "TAIEX", "TPEX", "FITXN*1"]


def _safe_filename(symbol: str) -> str:
    return symbol.replace("*", "_STAR_").replace("/", "_").replace("^", "_CARET_")


def export_static_snapshot(
    *,
    data_dir: Path = DEFAULT_DATA_DIR,
    out_dir: Path = DEFAULT_OUT_DIR,
    max_bar_symbols: int = 80,
    source_tag: str = "xq_local_host",
) -> dict[str, Any]:
    out_dir.mkdir(parents=True, exist_ok=True)
    bars_dir = out_dir / "bars"
    bars_dir.mkdir(parents=True, exist_ok=True)

    quant = QuantEngine()
    gw = MarketGateway()

    warehouse_dir = data_dir / "warehouse"
    has_local_warehouse = (warehouse_dir / "warehouse.duckdb").exists()

    symbols_dir: list[dict[str, str]] = []
    bars_by_sym: dict[str, list[dict[str, Any]]] = {}
    chips_by_sym: dict[str, list[dict[str, Any]]] = {}
    funda_by_sym: dict[str, list[dict[str, Any]]] = {}
    watchlist: list[dict[str, Any]] = []
    special_rankings: dict[str, Any]
    investment_report: dict[str, Any]

    if has_local_warehouse:
        warehouse = MarketWarehouse(warehouse_dir)
        state_store = AppStateStore(data_dir / "app.db")
        try:
            symbols_dir = warehouse.search_symbols("", limit=5000)
            watchlist = state_store.list_watchlist()
            available = warehouse.list_available_symbols()

            # Prioritize core indices/bluechips + user watchlist + top remaining symbols
            priority: list[str] = []
            for s in CORE_SYMBOLS + [str(w["symbol"]).upper() for w in watchlist] + available:
                if s not in priority and s in available:
                    priority.append(s)
                if len(priority) >= max_bar_symbols:
                    break

            for sym in priority:
                bars = warehouse.get_daily_bars(sym, limit=360)
                if not bars:
                    continue
                bars_by_sym[sym] = bars
                chips_by_sym[sym] = warehouse.get_chips(sym, limit=40)
                funda_by_sym[sym] = warehouse.get_fundamentals(sym, limit=8)
                last = bars[-1]
                prev = bars[-2] if len(bars) >= 2 else last
                gw.ingest_quote(
                    {
                        "symbol": sym,
                        "market": last["market"],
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

            special_rankings = build_special_rankings(warehouse, gw, tab="byVol", limit=30)
            investment_report = build_investment_report(warehouse, quant, adj=True)
            wh_stats = warehouse.stats()
        finally:
            warehouse.close()
    else:
        # CI fallback when local DuckDB is not present (uses verified real historical golden fixture)
        source_tag = "ci_golden_real_fixture"
        raw = json.loads(GOLDEN_PATH.read_text(encoding="utf-8"))
        names = {
            "2330": ("台積電", "tse", "上市 · 半導體"),
            "TAIEX": ("加權指數", "idx", "指數"),
            "TPEX": ("櫃買指數", "idx", "指數"),
            "FITXN*1": ("台指期近全", "fut", "期貨"),
        }
        for orig_sym, entry in raw["symbols"].items():
            sym = orig_sym.upper()
            bars = entry["bars"]
            bars_by_sym[sym] = bars
            chips_by_sym[sym] = []
            funda_by_sym[sym] = []
            name, mkt, sec = names.get(sym, (sym, entry["market"], ""))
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
        watchlist = [
            {"symbol": s["symbol"], "market": s["market"], "name": s["name"]} for s in symbols_dir[:3]
        ]
        special_items = [
            {
                "symbol": sym,
                "name": names.get(sym, (sym, "", ""))[0],
                "market": bars[-1]["market"],
                "price": bars[-1]["close"],
                "changePct": round(((bars[-1]["close"] - bars[-2]["close"]) / bars[-2]["close"]) * 100.0, 2),
                "volume": bars[-1]["volume"],
            }
            for sym, bars in bars_by_sym.items()
            if len(bars) >= 2
        ]
        special_rankings = {
            "tab": "byVol",
            "tabs": SPECIAL_RANKING_TABS,
            "count": len(special_items),
            "items": sorted(special_items, key=lambda x: float(x["volume"]), reverse=True),
        }
        sc_tmp = scan_universe(bars_by_sym, mode="all", engine=quant)
        bull_cnt = sum(1 for x in sc_tmp["items"] if x["aiScore"] > 0)
        bear_cnt = sum(1 for x in sc_tmp["items"] if x["aiScore"] < 0)
        tot = max(1, len(sc_tmp["items"]))
        investment_report = {
            "benchmarks": {},
            "breadth": {
                "total": len(sc_tmp["items"]),
                "bullCount": bull_cnt,
                "bearCount": bear_cnt,
                "neutralCount": len(sc_tmp["items"]) - bull_cnt - bear_cnt,
                "bullPct": round(bull_cnt / tot * 100.0, 1),
                "bearPct": round(bear_cnt / tot * 100.0, 1),
            },
            "bullTop30": [x for x in sc_tmp["items"] if x["aiScore"] > 0],
            "bearTop30": [x for x in sc_tmp["items"] if x["aiScore"] < 0],
        }
        wh_stats = {
            "dailyBars": sum(len(b) for b in bars_by_sym.values()),
            "symbolsWithBars": len(bars_by_sym),
            "directorySymbols": len(symbols_dir),
        }

    # Write per-symbol split bar files (compact & fast on-demand loading)
    snap_quotes = gw.snapshot_quotes()
    bar_files_map: dict[str, str] = {}
    for sym, bars in bars_by_sym.items():
        fname = f"{_safe_filename(sym)}.json"
        bar_files_map[sym] = f"bars/{fname}"
        sym_payload = {
            "symbol": sym,
            "market": bars[-1]["market"],
            "timeframe": "1D",
            "adj": True,
            "count": len(bars),
            "bars": bars,
            "chips": chips_by_sym.get(sym, []),
            "fundamentals": funda_by_sym.get(sym, []),
            "latestQuote": snap_quotes.get(sym),
            "indicators": quant.compute(bars, adj=True),
            "aiDiagnosis": quant.evaluate_ai_score(bars, adj=True),
        }
        (bars_dir / fname).write_text(
            json.dumps(sym_payload, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )

    screener = scan_universe(bars_by_sym, mode="all", engine=quant)
    now_iso = datetime.now(TW_TZ).isoformat()

    # 1. market_directory.json (all 2,400+ symbols)
    (out_dir / "market_directory.json").write_text(
        json.dumps(symbols_dir, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    # 2. bootstrap.json (fast startup payload — bars loaded lazily per symbol!)
    bootstrap_payload = {
        "generatedAt": now_iso,
        "source": source_tag,
        "health": {
            "status": "ok",
            "version": "2.1.0",
            "server_time": now_iso,
            "architecture": f"static-snapshot ({source_tag}) + browser-gate2-fallback",
            "active_clients": 0,
            "indicator_plugins": quant.registry.list_ids(),
            "warehouse": wh_stats,
            "gateway": gw.health_report(),
        },
        "watchlist": watchlist,
        "quotes": snap_quotes,
        "screener": screener,
        "specialRankings": special_rankings,
        "globalQuotes": {
            "categories": GLOBAL_CATEGORY_LABELS,
            "selectedCategory": "global_stocks",
            "count": len(GLOBAL_QUOTES_CATALOG),
            "items": [g for g in GLOBAL_QUOTES_CATALOG if g["category"] == "global_stocks"],
        },
        "investmentReport": investment_report,
    }
    (out_dir / "bootstrap.json").write_text(
        json.dumps(bootstrap_payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    # 3. manifest.json
    manifest = {
        "version": 2,
        "generatedAt": now_iso,
        "source": source_tag,
        "directoryCount": len(symbols_dir),
        "barSymbolCount": len(bar_files_map),
        "barFiles": bar_files_map,
    }
    (out_dir / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    return manifest


def push_snapshot_to_pages_data_branch(snapshot_dir: Path, repo_root: Path = ROOT) -> bool:
    """Push ONLY snapshot/ artifacts to an isolated orphan `pages-data` branch (never touches `main`)."""
    remote = subprocess.check_output(
        ["git", "-C", str(repo_root), "remote", "get-url", "origin"], text=True
    ).strip()

    def _git_cfg(key: str, default: str) -> str:
        res = subprocess.run(
            ["git", "-C", str(repo_root), "config", "--get", key],
            capture_output=True,
            text=True,
            check=False,
        )
        return res.stdout.strip() or default

    author_name = _git_cfg("user.name", "stock-market-pro-v2-bot")
    author_email = _git_cfg("user.email", "xq-snapshot@users.noreply.github.com")

    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = Path(tmp)
        target = tmp_path / "snapshot"
        shutil.copytree(snapshot_dir, target)
        subprocess.check_call(["git", "init", "-b", "pages-data"], cwd=tmp_path)
        subprocess.check_call(["git", "config", "user.name", author_name], cwd=tmp_path)
        subprocess.check_call(["git", "config", "user.email", author_email], cwd=tmp_path)
        subprocess.check_call(["git", "add", "snapshot"], cwd=tmp_path)
        msg = f"data(xq-snapshot): update static snapshot {datetime.now(TW_TZ).strftime('%Y-%m-%d %H:%M')}"
        subprocess.check_call(["git", "commit", "-m", msg], cwd=tmp_path)
        subprocess.check_call(["git", "remote", "add", "origin", remote], cwd=tmp_path)
        subprocess.check_call(["git", "push", "--force", "origin", "pages-data"], cwd=tmp_path)
    return True


def main() -> None:
    parser = argparse.ArgumentParser(description="Export XQ/local warehouse data to split static snapshots.")
    parser.add_argument("--data-dir", type=Path, default=DEFAULT_DATA_DIR)
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_OUT_DIR)
    parser.add_argument("--max-symbols", type=int, default=80)
    parser.add_argument(
        "--push-pages-data", action="store_true", help="Force-push snapshot to pages-data branch"
    )
    args = parser.parse_args()

    manifest = export_static_snapshot(
        data_dir=args.data_dir,
        out_dir=args.out_dir,
        max_bar_symbols=args.max_symbols,
    )
    print(
        f"Snapshot exported: source={manifest['source']} "
        f"dir={manifest['directoryCount']} bars={manifest['barSymbolCount']}"
    )
    if args.push_pages_data:
        push_snapshot_to_pages_data_branch(args.out_dir)
        print("Pushed snapshot cleanly to isolated `pages-data` branch.")


if __name__ == "__main__":
    main()
