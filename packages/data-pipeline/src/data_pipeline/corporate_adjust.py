"""Unified backward corporate-action adjustment (cash dividends, stock dividends, splits)."""

from __future__ import annotations

from typing import Any


def apply_backward_adjustments(
    bars: list[dict[str, Any]],
    events: list[dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    """
    Compute backward-adjusted OHLC series from raw bars + corporate events without mutating input.

    Taiwan market formula on ex-date D (given prior close P_prev):
      - Cash dividend C: factor = max((P_prev - C) / P_prev, 1e-6)
      - Stock dividend S (per 10-TWD par share, i.e., shares_ratio = 1 + S / 10): factor /= (1 + S / 10)
      - Split ratio R (e.g. 2.0 for 2-for-1 split): factor /= R
    All bars strictly before ex-date D are multiplied by the cumulative factor.
    """
    if not bars:
        return []

    events_by_date: dict[str, list[dict[str, Any]]] = {}
    for ev in events or []:
        d = str(ev.get("eventDate") or ev.get("event_date") or "").replace("/", "-")[:10]
        if d:
            events_by_date.setdefault(d, []).append(ev)

    sorted_bars = sorted(bars, key=lambda b: str(b["tradeDate"]).replace("/", "-"))
    n = len(sorted_bars)
    factors = [1.0] * n

    cum_factor = 1.0
    for i in range(n - 1, -1, -1):
        bar = sorted_bars[i]
        factors[i] = cum_factor
        d = str(bar["tradeDate"]).replace("/", "-")[:10]
        evs = events_by_date.get(d)
        if evs and i > 0:
            prev_close = float(sorted_bars[i - 1]["close"])
            if prev_close > 0:
                step = 1.0
                for ev in evs:
                    cash_div = float(ev.get("cashDiv") or ev.get("cash_div") or 0.0)
                    stock_div = float(ev.get("stockDiv") or ev.get("stock_div") or 0.0)
                    split_ratio = float(ev.get("splitRatio") or ev.get("split_ratio") or 1.0)
                    if cash_div > 0 and cash_div < prev_close:
                        step *= (prev_close - cash_div) / prev_close
                    if stock_div > 0:
                        step /= 1.0 + stock_div / 10.0
                    if split_ratio > 0 and split_ratio != 1.0:
                        step /= split_ratio
                cum_factor *= step

    out: list[dict[str, Any]] = []
    for bar, fac in zip(sorted_bars, factors, strict=True):
        cloned = dict(bar)
        # Preserve upstream Yahoo adjusted fields if no explicit events were provided and adjClose exists
        if not events_by_date and bar.get("adjClose") is not None:
            out.append(cloned)
            continue
        cloned["adjOpen"] = round(float(bar["open"]) * fac, 4)
        cloned["adjHigh"] = round(float(bar["high"]) * fac, 4)
        cloned["adjLow"] = round(float(bar["low"]) * fac, 4)
        cloned["adjClose"] = round(float(bar["close"]) * fac, 4)
        out.append(cloned)
    return out
