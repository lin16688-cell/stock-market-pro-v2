"""Pure NumPy numerical primitives for indicators (zero mutation, unified adj/raw price selection)."""

from __future__ import annotations

import math
from typing import Any

import numpy as np
from numpy.typing import NDArray

FloatArray = NDArray[np.float64]


def extract_ohlcv(
    bars: list[dict[str, Any]], *, adj: bool = True
) -> tuple[FloatArray, FloatArray, FloatArray, FloatArray, FloatArray]:
    """Extract (open, high, low, close, volume) arrays honoring unified adj/raw mode."""
    n = len(bars)
    if n == 0:
        empty = np.empty(0, dtype=np.float64)
        return empty, empty, empty, empty, empty

    o = np.empty(n, dtype=np.float64)
    h = np.empty(n, dtype=np.float64)
    lo = np.empty(n, dtype=np.float64)
    c = np.empty(n, dtype=np.float64)
    v = np.empty(n, dtype=np.float64)

    for i, b in enumerate(bars):
        if adj and b.get("adjClose") is not None:
            o[i] = float(b.get("adjOpen") or b["open"])
            h[i] = float(b.get("adjHigh") or b["high"])
            lo[i] = float(b.get("adjLow") or b["low"])
            c[i] = float(b["adjClose"])
        else:
            o[i] = float(b["open"])
            h[i] = float(b["high"])
            lo[i] = float(b["low"])
            c[i] = float(b["close"])
        v[i] = float(b.get("volume") or 0.0)
    return o, h, lo, c, v


def sma(values: FloatArray, period: int) -> FloatArray:
    n = len(values)
    out = np.full(n, np.nan, dtype=np.float64)
    p = max(1, int(period))
    if n < p:
        return out
    csum = np.cumsum(values, dtype=np.float64)
    csum[p:] = csum[p:] - csum[:-p]
    out[p - 1 :] = csum[p - 1 :] / p
    return out


def ema(values: FloatArray, period: int) -> FloatArray:
    n = len(values)
    out = np.full(n, np.nan, dtype=np.float64)
    if n == 0:
        return out
    p = max(1, int(period))
    k = 2.0 / (p + 1.0)
    out[0] = values[0]
    for i in range(1, n):
        out[i] = values[i] * k + out[i - 1] * (1.0 - k)
    return out


def wma(values: FloatArray, period: int) -> FloatArray:
    n = len(values)
    out = np.full(n, np.nan, dtype=np.float64)
    p = max(1, int(period))
    if n < p:
        return out
    weights = np.arange(1, p + 1, dtype=np.float64)
    denom = float(weights.sum())
    for i in range(p - 1, n):
        out[i] = float(np.dot(values[i - p + 1 : i + 1], weights)) / denom
    return out


def wilder_atr(high: FloatArray, low: FloatArray, close: FloatArray, period: int) -> FloatArray:
    n = len(close)
    out = np.full(n, np.nan, dtype=np.float64)
    if n == 0:
        return out
    p = max(1, int(period))
    tr = np.empty(n, dtype=np.float64)
    tr[0] = high[0] - low[0]
    if n > 1:
        prev_c = close[:-1]
        tr[1:] = np.maximum(
            high[1:] - low[1:],
            np.maximum(np.abs(high[1:] - prev_c), np.abs(low[1:] - prev_c)),
        )
    if n < p:
        return out
    out[p - 1] = float(np.mean(tr[:p]))
    for i in range(p, n):
        out[i] = (out[i - 1] * (p - 1) + tr[i]) / p
    return out


def wilder_rsi(close: FloatArray, period: int) -> FloatArray:
    """Exact Wilder RSI aligned with v1 06-indicators.js:1738-1762."""
    n = len(close)
    out = np.full(n, 50.0, dtype=np.float64)
    if n <= 1:
        return out
    p = max(1, int(period))
    avg_gain = 0.0
    avg_loss = 0.0
    for i in range(1, n):
        diff = float(close[i] - close[i - 1])
        gain = diff if diff > 0 else 0.0
        loss = -diff if diff < 0 else 0.0
        if i <= p:
            avg_gain += gain / p
            avg_loss += loss / p
            if i == p:
                rs = 100.0 if avg_loss == 0.0 else avg_gain / avg_loss
                out[i] = 100.0 - 100.0 / (1.0 + rs)
            else:
                out[i] = 50.0
        else:
            avg_gain = (avg_gain * (p - 1) + gain) / p
            avg_loss = (avg_loss * (p - 1) + loss) / p
            rs = 100.0 if avg_loss == 0.0 else avg_gain / avg_loss
            out[i] = 100.0 - 100.0 / (1.0 + rs)
    return out


def macd(
    close: FloatArray, fast: int = 12, slow: int = 26, signal: int = 9
) -> tuple[FloatArray, FloatArray, FloatArray]:
    dif = ema(close, fast) - ema(close, slow)
    dea = ema(dif, signal)
    osc = (dif - dea) * 2.0
    return dif, dea, osc


def ehlers_us(close: FloatArray, period: int) -> FloatArray:
    """Ehlers Ultimate Smoother (2nd-order IIR filter)."""
    n = len(close)
    out = np.copy(close)
    p = max(2, int(period))
    if n < 3:
        return out
    f = (1.414 * math.pi) / p
    a1 = math.exp(-f)
    c2 = 2.0 * a1 * math.cos(f)
    c3 = -(a1 * a1)
    c1 = (1.0 + c2 - c3) / 4.0
    for i in range(2, n):
        out[i] = (
            (1.0 - c1) * close[i]
            + (2.0 * c1 - c2) * close[i - 1]
            - (c1 + c3) * close[i - 2]
            + c2 * out[i - 1]
            + c3 * out[i - 2]
        )
    return out


def to_nullable_list(arr: FloatArray, *, decimals: int = 4) -> list[float | None]:
    return [None if not math.isfinite(float(x)) else round(float(x), decimals) for x in arr]
