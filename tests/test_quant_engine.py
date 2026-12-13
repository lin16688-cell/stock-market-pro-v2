"""Tests for QuantEngine (15 plugins, full 74-cond RS-MACD, 9-state Tower, V44, MTF 3K, Screener)."""

from __future__ import annotations

import json
from pathlib import Path

from quant_engine import QuantEngine, scan_universe

GOLDEN_PATH = Path(__file__).resolve().parent / "golden" / "fixtures" / "real_market_samples.json"


def _load_real_samples() -> dict[str, list[dict]]:
    raw = json.loads(GOLDEN_PATH.read_text(encoding="utf-8"))
    return {sym: entry["bars"] for sym, entry in raw["symbols"].items()}


def test_all_15_plugins_run_on_real_golden_bars_without_mutating_input() -> None:
    samples = _load_real_samples()
    bars_2330 = samples["2330"]
    snapshot_before = json.dumps(bars_2330, sort_keys=True)

    eng = QuantEngine()
    assert len(eng.registry.list_ids()) == 15
    assert "mtf_3k" in eng.registry.list_ids()

    out = eng.compute(bars_2330, adj=True)
    # Input must never be mutated (fixes v1 06-indicators.js in-place mutation)
    assert json.dumps(bars_2330, sort_keys=True) == snapshot_before

    assert len(out["supertrend"]["trend"]) == len(bars_2330)
    assert len(out["tower"]["items"]) == len(bars_2330)
    assert len(out["bbp_rsi"]["items"]) == len(bars_2330)
    assert len(out["rs_macd"]["items"]) == len(bars_2330)
    assert out["best_auto_ma"]["bestMa"] is not None
    assert out["kdj_swing"]["swingHigh"] >= out["kdj_swing"]["swingLow"]


def test_tower_emits_full_9_state_codes_across_real_market_data() -> None:
    samples = _load_real_samples()
    eng = QuantEngine()
    seen_states: set[int] = set()
    for bars in samples.values():
        res = eng.compute(bars, plugin_ids=["tower"])["tower"]["items"]
        seen_states.update(item["stateCode"] for item in res if item["stateCode"] > 0)
    # Must not collapse states >5 into 5 as v1 backend did
    assert any(s >= 6 for s in seen_states), f"Expected full 9-state codes >=6, got {seen_states}"


def test_best_auto_ma_respects_opt_mode_zero() -> None:
    bars = _load_real_samples()["2330"]
    eng = QuantEngine()
    res0 = eng.compute(bars, plugin_ids=["best_auto_ma"], params_by_id={"best_auto_ma": {"optMode": 0}})[
        "best_auto_ma"
    ]
    assert res0["bestMa"] is not None
    assert res0["testedCount"] > 0


def test_ai_score_and_point_in_time_backtest_scan_on_real_samples() -> None:
    samples = _load_real_samples()
    eng = QuantEngine()

    score_2330 = eng.evaluate_ai_score(samples["2330"], adj=True)
    assert -100.0 <= score_2330["aiScore"] <= 100.0
    assert score_2330["signal"] in ("buy", "sell", "neutral")

    # Point-in-time backtest strictly before the final 10 trading days
    cutoff_date = samples["2330"][-15]["tradeDate"]
    bt = scan_universe(samples, mode="all", backtest_date=cutoff_date, engine=eng)
    assert bt["scannedCount"] == 4
    assert bt["matchedCount"] == 4
    for item in bt["items"]:
        assert item["tradeDate"] <= cutoff_date
        assert item["forward"]["dirRet1"] is not None
        assert item["forward"]["dirRet5"] is not None
        assert item["forward"]["mfePct"] is not None
