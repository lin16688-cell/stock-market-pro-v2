"""Tests for SQLite WAL AppStateStore and DuckDB/Parquet MarketWarehouse."""

from __future__ import annotations

import json
from pathlib import Path

from storage import AppStateStore, MarketWarehouse

GOLDEN_PATH = Path(__file__).resolve().parent / "golden" / "fixtures" / "real_market_samples.json"


def test_sqlite_store_scope_isolation_and_crud(tmp_path: Path) -> None:
    store = AppStateStore(tmp_path / "app.db")

    # Scope isolation: desktop_layout never overwritten by mobile_layout
    store.put_settings("desktop_layout", {"cardRects": {"left": 66.5}}, updated_at=1000)
    store.put_settings("mobile_layout", {"fontScale": 110}, updated_at=2000)
    # Older timestamp should not overwrite newer unless force=True
    store.put_settings("desktop_layout", {"cardRects": {"left": 50.0}}, updated_at=500)

    desktop = store.get_settings("desktop_layout")
    assert desktop["scopes"]["desktop_layout"]["cardRects"]["left"] == 66.5
    assert "mobile_layout" not in desktop["scopes"]

    # Watchlist replace & ordering
    wl = store.replace_watchlist(
        [
            {"symbol": "2330", "market": "tse", "name": "台積電"},
            {"symbol": "6190", "market": "otc", "name": "萬泰科"},
        ]
    )
    assert [x["symbol"] for x in wl] == ["2330", "6190"]

    # Drawings CRUD
    store.upsert_drawing(
        drawing_id="d1",
        symbol="6190",
        timeframe="1D",
        tool_type="trendline",
        payload={"p1": [10, 60.2], "p2": [20, 66.8], "color": "#facc15"},
    )
    assert len(store.list_drawings("6190", "1D")) == 1
    assert store.delete_drawing("d1") is True
    assert store.list_drawings("6190", "1D") == []

    # Backtest history & limit pruning
    for i in range(5):
        store.save_backtest(
            record_id=f"bt-{i}",
            backtest_date="2026-12-01",
            mode="ai_buy",
            params={"sensitivity": "normal"},
            summary={"winRate": 62.5},
            items=[],
            run_at=1000 + i,
            max_records=3,
        )
    records = store.list_backtests(limit=10)
    assert [r["id"] for r in records] == ["bt-4", "bt-3", "bt-2"]

    # Query history recency order
    store.record_query_history("2330", "tse", "台積電")
    store.record_query_history("6190", "otc", "萬泰科")
    hist = store.list_query_history()
    assert hist[0]["symbol"] == "6190"


def test_duckdb_warehouse_ingests_real_golden_bars_and_exports_parquet(tmp_path: Path) -> None:
    golden = json.loads(GOLDEN_PATH.read_text(encoding="utf-8"))
    wh = MarketWarehouse(tmp_path / "warehouse")
    try:
        total = 0
        for _sym, entry in golden["symbols"].items():
            total += wh.upsert_daily_bars(entry["bars"], source="twse_official")
        assert total == 480

        # Idempotent upsert check (re-inserting same rows keeps exact count)
        wh.upsert_daily_bars(golden["symbols"]["2330"]["bars"], source="twse_official")
        assert wh.stats()["dailyBars"] == 480
        assert wh.list_available_symbols() == ["2330", "FITXN*1", "TAIEX", "TPEX"]

        bars_2330 = wh.get_daily_bars("2330", limit=30)
        assert len(bars_2330) == 30
        assert bars_2330[0]["tradeDate"] < bars_2330[-1]["tradeDate"]

        # Chips & fundamentals (including OTC)
        wh.upsert_chips(
            [
                {
                    "symbol": "6190",
                    "market": "otc",
                    "tradeDate": "2026-12-11",
                    "foreignNet": -350.0,
                    "trustNet": 0.0,
                    "dealerNet": -42.0,
                    "marginBal": 8500.0,
                }
            ]
        )
        assert wh.get_chips("6190")[0]["foreignNet"] == -350.0

        wh.upsert_symbols(
            [
                {"code": "2330", "name": "台積電", "market": "tse", "sector": "上市 · 半導體"},
                {"code": "6190", "name": "萬泰科", "market": "otc", "sector": "上櫃 · 電子零組件"},
            ]
        )
        hits = wh.search_symbols("619")
        assert hits[0]["symbol"] == "6190"

        pq_file = wh.export_daily_parquet()
        assert pq_file.exists() and pq_file.stat().st_size > 0
    finally:
        wh.close()
