"""Full-market screener and point-in-time backtest evaluator (no 180-symbol hard cap)."""

from __future__ import annotations

from typing import Any

from .engine import QuantEngine


def evaluate_forward_returns(
    bars: list[dict[str, Any]],
    entry_idx: int,
    direction: int = 1,
) -> dict[str, float | None]:
    """Compute directional 1/3/5-day returns plus MFE/MAE after backtest entry date."""
    n = len(bars)
    if entry_idx < 0 or entry_idx >= n - 1:
        return {
            "dirRet1": None,
            "dirRet3": None,
            "dirRet5": None,
            "dirRetLatest": None,
            "mfePct": None,
            "maePct": None,
        }

    entry_price = float(bars[entry_idx].get("adjClose") or bars[entry_idx]["close"])
    if entry_price <= 0:
        return {
            "dirRet1": None,
            "dirRet3": None,
            "dirRet5": None,
            "dirRetLatest": None,
            "mfePct": None,
            "maePct": None,
        }

    def _ret_at(offset: int) -> float | None:
        idx = entry_idx + offset
        if idx >= n:
            return None
        px = float(bars[idx].get("adjClose") or bars[idx]["close"])
        return round(direction * ((px - entry_price) / entry_price) * 100.0, 2)

    future = bars[entry_idx + 1 :]
    future_rets = [
        direction * ((float(b.get("adjClose") or b["close"]) - entry_price) / entry_price) * 100.0
        for b in future
    ]
    latest_px = float(bars[-1].get("adjClose") or bars[-1]["close"])
    return {
        "dirRet1": _ret_at(1),
        "dirRet3": _ret_at(3),
        "dirRet5": _ret_at(5),
        "dirRetLatest": round(direction * ((latest_px - entry_price) / entry_price) * 100.0, 2),
        "mfePct": round(max(future_rets), 2) if future_rets else None,
        "maePct": round(min(future_rets), 2) if future_rets else None,
    }


def scan_universe(
    bars_by_symbol: dict[str, list[dict[str, Any]]],
    *,
    mode: str = "ai_buy",
    sensitivity: str = "normal",
    backtest_date: str | None = None,
    adj: bool = True,
    engine: QuantEngine | None = None,
) -> dict[str, Any]:
    """
    Scan ALL symbols provided (zero artificial 180-symbol truncation).
    When backtest_date is specified, slices each symbol strictly to <= backtest_date (no look-ahead).
    """
    eng = engine or QuantEngine()
    items: list[dict[str, Any]] = []

    for sym, full_bars in bars_by_symbol.items():
        if len(full_bars) < 35:
            continue
        if backtest_date:
            cutoff_idx = -1
            for i, b in enumerate(full_bars):
                if str(b["tradeDate"]) <= backtest_date:
                    cutoff_idx = i
            if cutoff_idx < 30:
                continue
            eval_bars = full_bars[: cutoff_idx + 1]
        else:
            cutoff_idx = len(full_bars) - 1
            eval_bars = full_bars

        res = eng.evaluate_ai_score(eval_bars, adj=adj, sensitivity=sensitivity)
        sig = res["signal"]
        if mode == "ai_buy" and sig != "buy":
            continue
        if mode == "ai_sell" and sig != "sell":
            continue

        row: dict[str, Any] = {
            "symbol": sym,
            "market": eval_bars[-1].get("market", "tse"),
            "tradeDate": eval_bars[-1]["tradeDate"],
            "close": eval_bars[-1]["close"],
            **res,
        }
        if backtest_date:
            direction = -1 if mode == "ai_sell" or sig == "sell" else 1
            row["forward"] = evaluate_forward_returns(full_bars, cutoff_idx, direction=direction)
        items.append(row)

    reverse = mode != "ai_sell"
    items.sort(key=lambda x: float(x["aiScore"]), reverse=reverse)
    return {
        "mode": mode,
        "sensitivity": sensitivity,
        "backtestDate": backtest_date,
        "scannedCount": len(bars_by_symbol),
        "matchedCount": len(items),
        "items": items,
    }
