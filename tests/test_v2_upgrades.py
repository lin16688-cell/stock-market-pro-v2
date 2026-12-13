"""Tests for v2 upgrades: RS-MACD weighted close, V44 plateau, 60 conditions, TAIFEX ZIP."""

from __future__ import annotations

import io
import json
import zipfile
from pathlib import Path

from data_pipeline.providers.taifex_cnyes_mops import TaifexProvider
from quant_engine import SCREENER_CONDITIONS, QuantEngine, evaluate_60_conditions, scan_universe

FIXTURE = Path(__file__).parent / "golden" / "fixtures" / "real_market_samples.json"


def _load_real_bars(sym: str = "2330") -> list[dict]:
    raw = json.loads(FIXTURE.read_text(encoding="utf-8"))
    return raw["symbols"][sym]["bars"]


def test_60_screener_conditions_catalog_and_custom_filter() -> None:
    assert len(SCREENER_CONDITIONS) == 60
    bars = _load_real_bars("2330")
    eng = QuantEngine()
    ind = eng.compute(bars, adj=True)
    flags = evaluate_60_conditions(bars, ind, adj=True)
    assert len(flags) == 60
    assert all(isinstance(v, bool) for v in flags.values())

    # Verify custom AND/OR screening and backtest Alpha summary
    raw = json.loads(FIXTURE.read_text(encoding="utf-8"))
    universe = {k.upper(): v["bars"] for k, v in raw["symbols"].items()}
    res = scan_universe(
        universe,
        mode="custom",
        selected_conditions=["st_bull", "st_bear"],
        logic="OR",
        backtest_date=bars[-10]["tradeDate"],
        engine=eng,
    )
    assert res["matchedCount"] >= 1
    assert res["backtestSummary"] is not None
    assert "taiexRet5Pct" in res["backtestSummary"]


def test_v44_plateau_and_rsmacd_weighted_close() -> None:
    bars = _load_real_bars("2330")
    eng = QuantEngine()
    ind = eng.compute(bars, plugin_ids=["best_auto_ma", "rs_macd", "mtf_3k", "kdj_swing"], adj=True)

    bma = ind["best_auto_ma"]
    assert bma["bestMa"] is not None
    assert isinstance(bma["isPlateau"], bool)
    assert "plateauRange" in bma

    rs_items = ind["rs_macd"]["items"]
    assert len(rs_items) == len(bars)
    assert isinstance(rs_items[-1]["conds"], list)

    mtf = ind["mtf_3k"]
    assert "refBuy" in mtf and "t1" in mtf and "t2" in mtf

    kdj = ind["kdj_swing"]
    assert kdj["swingHigh"] is not None and kdj["swingLow"] is not None


def test_taifex_daily_zip_parser_front_month_and_single_side_volume() -> None:
    # TAIFEX Daily_YYYY_MM_DD.csv columns: 日期,商品,月份,時間,價格,數量(B+S)
    csv_text = (
        "成交日期,商品代號,到期月份(週別),成交時間,成交價格,成交數量(B+S)\n"
        "20260401,TX     ,202604     ,084500,22000,10\n"
        "20260401,TX     ,202604     ,084530,22015,20\n"
        "20260401,TX     ,202604     ,084605,22005,8\n"
        "20260401,TX     ,202605     ,084510,21990,2\n"
        "20260401,TX     ,202604/202605,084515,10,4\n"
    )
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("Daily_2026_04_01.csv", csv_text.encode("cp950"))
    bars = TaifexProvider.parse_daily_zip_to_1m_bars(buf.getvalue())
    assert len(bars) == 2
    assert bars[0]["open"] == 22000.0
    assert bars[0]["high"] == 22015.0
    assert bars[0]["close"] == 22015.0
    assert bars[0]["volume"] == 15.0  # (10/2) + (20/2) single-side
    assert bars[0]["session"] == "day"
