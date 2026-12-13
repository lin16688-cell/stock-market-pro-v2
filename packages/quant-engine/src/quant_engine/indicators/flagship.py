"""Flagship overlay plugins: SuperTrend, KDJ, StepLines, USMA, WMA, DoubleRiver, ATR, 3K MTF, V44."""

from __future__ import annotations

from typing import Any

import numpy as np

from ..primitives import ehlers_us, ema, extract_ohlcv, sma, to_nullable_list, wilder_atr, wma
from ..registry import IndicatorPlugin


class SuperTrendPlugin(IndicatorPlugin):
    id = "supertrend"
    name = "SuperTrend 超級趨勢"
    category = "overlay"

    def default_params(self) -> dict[str, Any]:
        return {"periods": 8, "multiplier": 2.0, "adj": True}

    def compute(self, bars: list[dict[str, Any]], params: dict[str, Any] | None = None) -> dict[str, Any]:
        cfg = {**self.default_params(), **(params or {})}
        _, h, lo, c, _ = extract_ohlcv(bars, adj=bool(cfg["adj"]))
        n = len(c)
        if n == 0:
            return {"trend": [], "up": [], "dn": [], "buySignals": [], "sellSignals": []}

        atr = wilder_atr(h, lo, c, int(cfg["periods"]))
        mult = float(cfg["multiplier"])
        hl2 = (h + lo) / 2.0

        up = np.full(n, np.nan, dtype=np.float64)
        dn = np.full(n, np.nan, dtype=np.float64)
        trend = [1] * n
        buy_sigs: list[bool] = [False] * n
        sell_sigs: list[bool] = [False] * n

        for i in range(n):
            if np.isnan(atr[i]):
                continue
            basic_up = hl2[i] - mult * atr[i]
            basic_dn = hl2[i] + mult * atr[i]
            if i == 0 or np.isnan(up[i - 1]):
                up[i] = basic_up
                dn[i] = basic_dn
                trend[i] = 1
                continue
            up[i] = max(basic_up, up[i - 1]) if c[i - 1] > up[i - 1] else basic_up
            dn[i] = min(basic_dn, dn[i - 1]) if c[i - 1] < dn[i - 1] else basic_dn
            prev_t = trend[i - 1]
            if prev_t == -1 and c[i] > dn[i - 1]:
                trend[i] = 1
                buy_sigs[i] = True
            elif prev_t == 1 and c[i] < up[i - 1]:
                trend[i] = -1
                sell_sigs[i] = True
            else:
                trend[i] = prev_t

        return {
            "trend": trend,
            "up": to_nullable_list(up),
            "dn": to_nullable_list(dn),
            "buySignals": buy_sigs,
            "sellSignals": sell_sigs,
        }


class KdjSwingPlugin(IndicatorPlugin):
    id = "kdj_swing"
    name = "KDJ 波段轉折 & 雙重突破"
    category = "overlay"

    def default_params(self) -> dict[str, Any]:
        return {"length": 21, "rsvt": 5, "kt": 2, "confirmBars": 2, "adj": True}

    def compute(self, bars: list[dict[str, Any]], params: dict[str, Any] | None = None) -> dict[str, Any]:
        cfg = {**self.default_params(), **(params or {})}
        _, h, lo, c, _ = extract_ohlcv(bars, adj=bool(cfg["adj"]))
        n = len(c)
        if n == 0:
            return {"swingHigh": None, "swingLow": None, "targetLine": [], "doubleBreak": []}

        length = max(2, int(cfg["length"]))
        rsvt = max(1, int(cfg["rsvt"]))
        kt = max(1, int(cfg["kt"]))
        confirm = max(1, int(cfg["confirmBars"]))

        k_arr = np.full(n, 50.0, dtype=np.float64)
        d_arr = np.full(n, 50.0, dtype=np.float64)
        j_arr = np.full(n, 50.0, dtype=np.float64)
        for i in range(n):
            start = max(0, i - length + 1)
            hh = float(np.max(h[start : i + 1]))
            ll = float(np.min(lo[start : i + 1]))
            rsv = 50.0 if hh == ll else ((float(c[i]) - ll) / (hh - ll)) * 100.0
            if i == 0:
                k_arr[i] = rsv
                d_arr[i] = rsv
            else:
                k_arr[i] = (k_arr[i - 1] * (rsvt - 1) + rsv) / rsvt
                d_arr[i] = (d_arr[i - 1] * (kt - 1) + k_arr[i]) / kt
            j_arr[i] = 3.0 * k_arr[i] - 2.0 * d_arr[i]

        target_line: list[float | None] = [None] * n
        double_break: list[bool] = [False] * n
        swing_high = float(np.max(h[-min(n, 60) :]))
        swing_low = float(np.min(lo[-min(n, 60) :]))
        active_target: float | None = None

        for i in range(confirm * 2, n):
            piv = i - confirm
            if j_arr[piv] > j_arr[piv - 1] and j_arr[piv] >= j_arr[piv + 1]:
                active_target = float(h[piv])
            target_line[i] = round(active_target, 4) if active_target is not None else None
            if (
                active_target is not None
                and c[i] > active_target
                and c[i - 1] <= active_target
                and j_arr[i] > d_arr[i]
            ):
                double_break[i] = True

        return {
            "swingHigh": round(swing_high, 4),
            "swingLow": round(swing_low, 4),
            "targetLine": target_line,
            "doubleBreak": double_break,
            "k": to_nullable_list(k_arr, decimals=2),
            "d": to_nullable_list(d_arr, decimals=2),
            "j": to_nullable_list(j_arr, decimals=2),
        }


class StepLinesPlugin(IndicatorPlugin):
    id = "step_lines"
    name = "昨收強度步進預顯線"
    category = "overlay"

    def default_params(self) -> dict[str, Any]:
        return {"levels": [1.02, 1.03, 1.05, 1.07, 0.98, 0.97, 0.95, 0.93]}

    def compute(self, bars: list[dict[str, Any]], params: dict[str, Any] | None = None) -> dict[str, Any]:
        cfg = {**self.default_params(), **(params or {})}
        if len(bars) < 2:
            return {"prevClose": None, "lines": {}}
        prev_c = float(bars[-2]["close"])
        return {
            "prevClose": round(prev_c, 4),
            "lines": {str(lv): round(prev_c * float(lv), 4) for lv in cfg["levels"]},
        }


class UsmaPlugin(IndicatorPlugin):
    id = "usma"
    name = "Ehlers US 濾波均線"
    category = "overlay"

    def default_params(self) -> dict[str, Any]:
        return {"shortLen": 5, "medLen": 20, "longLen": 60, "adj": True}

    def compute(self, bars: list[dict[str, Any]], params: dict[str, Any] | None = None) -> dict[str, Any]:
        cfg = {**self.default_params(), **(params or {})}
        _, _, _, c, _ = extract_ohlcv(bars, adj=bool(cfg["adj"]))
        return {
            "short": to_nullable_list(ehlers_us(c, int(cfg["shortLen"]))),
            "med": to_nullable_list(ehlers_us(c, int(cfg["medLen"]))),
            "long": to_nullable_list(ehlers_us(c, int(cfg["longLen"]))),
        }


class WmaResoPlugin(IndicatorPlugin):
    id = "wma_reso"
    name = "WMA 色塊 & EMA 動態共振"
    category = "overlay"

    def default_params(self) -> dict[str, Any]:
        return {"wmaP1": 3, "wmaP2": 50, "emaP1": 10, "emaP2": 20, "adj": True}

    def compute(self, bars: list[dict[str, Any]], params: dict[str, Any] | None = None) -> dict[str, Any]:
        cfg = {**self.default_params(), **(params or {})}
        _, _, _, c, _ = extract_ohlcv(bars, adj=bool(cfg["adj"]))
        w1 = wma(c, int(cfg["wmaP1"]))
        w2 = wma(c, int(cfg["wmaP2"]))
        e1 = ema(c, int(cfg["emaP1"]))
        e2 = ema(c, int(cfg["emaP2"]))
        bull = [
            bool(not np.isnan(w1[i]) and not np.isnan(w2[i]) and w1[i] > w2[i] and e1[i] > e2[i])
            for i in range(len(c))
        ]
        bear = [
            bool(not np.isnan(w1[i]) and not np.isnan(w2[i]) and w1[i] < w2[i] and e1[i] < e2[i])
            for i in range(len(c))
        ]
        return {
            "wmaFast": to_nullable_list(w1),
            "wmaSlow": to_nullable_list(w2),
            "emaFast": to_nullable_list(e1),
            "emaSlow": to_nullable_list(e2),
            "bullReso": bull,
            "bearReso": bear,
        }


class DoubleRiverPlugin(IndicatorPlugin):
    """Double SMA/EMA River + 7 Trend Blocks using unified adjusted price series."""

    id = "double_river"
    name = "雙河流系統 & 七大趨勢區塊"
    category = "overlay"

    def default_params(self) -> dict[str, Any]:
        return {"shortLen": 10, "longLen": 46, "adj": True}

    def compute(self, bars: list[dict[str, Any]], params: dict[str, Any] | None = None) -> dict[str, Any]:
        cfg = {**self.default_params(), **(params or {})}
        _, _, _, c, _ = extract_ohlcv(bars, adj=bool(cfg["adj"]))
        s_len, l_len = int(cfg["shortLen"]), int(cfg["longLen"])
        sma_s, ema_s = sma(c, s_len), ema(c, s_len)
        sma_l, ema_l = sma(c, l_len), ema(c, l_len)
        trend_blocks: list[int] = []
        for i in range(len(c)):
            if np.isnan(sma_s[i]) or np.isnan(sma_l[i]):
                trend_blocks.append(0)
                continue
            up_s = max(float(sma_s[i]), float(ema_s[i]))
            dn_s = min(float(sma_s[i]), float(ema_s[i]))
            up_l = max(float(sma_l[i]), float(ema_l[i]))
            dn_l = min(float(sma_l[i]), float(ema_l[i]))
            ci = float(c[i])
            if ci > up_s and dn_s > up_l:
                trend_blocks.append(1)  # 強多主升
            elif ci >= dn_s and dn_s >= dn_l:
                trend_blocks.append(2)  # 多頭回測
            elif ci > up_l and ci < dn_s:
                trend_blocks.append(3)  # 多頭整理
            elif ci < dn_s and up_s < dn_l:
                trend_blocks.append(7)  # 強空主跌
            elif ci <= up_s and up_s <= up_l:
                trend_blocks.append(6)  # 空頭反彈受壓
            elif ci < dn_l:
                trend_blocks.append(5)  # 弱勢空方
            else:
                trend_blocks.append(4)  # 河道盤整
        return {
            "smaShort": to_nullable_list(sma_s),
            "emaShort": to_nullable_list(ema_s),
            "smaLong": to_nullable_list(sma_l),
            "emaLong": to_nullable_list(ema_l),
            "trendBlocks": trend_blocks,
        }


class AtrTrailPlugin(IndicatorPlugin):
    id = "atr_trail"
    name = "ATR 動態追蹤軌道"
    category = "overlay"

    def default_params(self) -> dict[str, Any]:
        return {"period": 10, "multiplier": 2.0, "adj": True}

    def compute(self, bars: list[dict[str, Any]], params: dict[str, Any] | None = None) -> dict[str, Any]:
        cfg = {**self.default_params(), **(params or {})}
        _, h, lo, c, _ = extract_ohlcv(bars, adj=bool(cfg["adj"]))
        atr = wilder_atr(h, lo, c, int(cfg["period"]))
        mult = float(cfg["multiplier"])
        return {
            "longStop": to_nullable_list(c - mult * atr),
            "shortStop": to_nullable_list(c + mult * atr),
        }


class Mtf3KPlugin(IndicatorPlugin):
    """Module 6: 3K Multi-Timeframe Entry Flow (now unified into backend & screener)."""

    id = "mtf_3k"
    name = "3K 多週期進場流程"
    category = "signal"

    def default_params(self) -> dict[str, Any]:
        return {"lookback": 20, "adj": True}

    def compute(self, bars: list[dict[str, Any]], params: dict[str, Any] | None = None) -> dict[str, Any]:
        cfg = {**self.default_params(), **(params or {})}
        o, h, lo, c, _ = extract_ohlcv(bars, adj=bool(cfg["adj"]))
        n = len(c)
        if n < 25:
            return {
                "step1Direction": False,
                "step2Sweep": False,
                "step3Trigger": False,
                "t1": None,
                "t2": None,
            }

        lb = int(cfg["lookback"])
        prior_low = float(np.min(lo[-lb - 2 : -2]))
        recent_low = float(np.min(lo[-3:]))
        step1 = bool(recent_low < prior_low and c[-1] > prior_low)
        step2 = bool(lo[-2] <= recent_low * 1.005 and c[-2] > o[-2])
        step3 = bool(step1 and c[-1] > o[-1] and c[-1] > h[-2])
        risk = max(float(c[-1] - recent_low), float(c[-1]) * 0.01)
        return {
            "step1Direction": step1,
            "step2Sweep": step2,
            "step3Trigger": step3,
            "sweepLow": round(recent_low, 4),
            "t1": round(float(c[-1]) + risk * 1.5, 4),
            "t2": round(float(c[-1]) + risk * 2.5, 4),
        }


class BestAutoMaPlugin(IndicatorPlugin):
    """
    Module 7: V44 Auto Best Moving Average Optimizer (vectorized NumPy + warmup preservation).
    Fixes v1 optMode=0 falsy bug and warmup truncation bug.
    """

    id = "best_auto_ma"
    name = "V44 自動最佳均線回測"
    category = "overlay"

    def default_params(self) -> dict[str, Any]:
        return {
            "minPeriod": 5,
            "maxPeriod": 240,
            "step": 5,
            "optMode": 1,  # 0=stable, 1=winRate, 2=totalReturn
            "windowBars": 750,
            "adj": True,
        }

    def compute(self, bars: list[dict[str, Any]], params: dict[str, Any] | None = None) -> dict[str, Any]:
        cfg = {**self.default_params(), **(params or {})}
        _, _, _, c, _ = extract_ohlcv(bars, adj=bool(cfg["adj"]))
        n = len(c)
        if n < 30:
            return {
                "bestMa": None,
                "winRate": 0.0,
                "totalReturnPct": 0.0,
                "trades": 0,
                "holding": "flat",
                "series": [],
            }

        min_p = max(2, int(cfg["minPeriod"]))
        max_p = min(int(cfg["maxPeriod"]), n - 5)
        step = max(1, int(cfg["step"]))
        opt_mode = int(cfg["optMode"]) if cfg.get("optMode") is not None else 1
        win_start = max(0, n - int(cfg["windowBars"]))

        csum = np.concatenate(([0.0], np.cumsum(c, dtype=np.float64)))
        candidates = list(range(min_p, max_p + 1, step))
        if not candidates:
            candidates = [min(20, max(2, n // 3))]

        best_score = -1e18
        best_result: dict[str, Any] | None = None

        for p in candidates:
            ma_arr = (csum[p:] - csum[:-p]) / p  # aligned to index p-1 .. n-1
            eval_start = max(win_start, p)
            if eval_start >= n - 1:
                continue

            holding = False
            entry = 0.0
            wins = 0
            trades = 0
            cum_ret = 1.0
            for idx in range(eval_start, n):
                ma_now = float(ma_arr[idx - p + 1])
                ma_prev = float(ma_arr[idx - p])
                c_now, c_prev = float(c[idx]), float(c[idx - 1])
                if not holding and c_now > ma_now and c_prev <= ma_prev:
                    holding = True
                    entry = c_now
                elif holding and c_now < ma_now and c_prev >= ma_prev:
                    ret = (c_now - entry) / entry if entry > 0 else 0.0
                    cum_ret *= 1.0 + ret
                    trades += 1
                    if ret > 0:
                        wins += 1
                    holding = False

            open_ret = ((float(c[-1]) - entry) / entry) if (holding and entry > 0) else 0.0
            total_ret_pct = (cum_ret * (1.0 + open_ret) - 1.0) * 100.0
            win_rate = (wins / trades * 100.0) if trades > 0 else 0.0

            if opt_mode == 1:
                score = win_rate * 10.0 + total_ret_pct
            elif opt_mode == 2:
                score = total_ret_pct * 10.0 + win_rate
            else:
                score = win_rate * 0.5 + total_ret_pct * 0.5

            if score > best_score:
                best_score = score
                best_result = {
                    "bestMa": p,
                    "winRate": round(win_rate, 2),
                    "wins": wins,
                    "losses": trades - wins,
                    "trades": trades,
                    "totalReturnPct": round(total_ret_pct, 2),
                    "openReturnPct": round(open_ret * 100.0, 2),
                    "holding": "long" if holding else "flat",
                    "testedCount": len(candidates),
                }

        if best_result is None:
            return {
                "bestMa": None,
                "winRate": 0.0,
                "totalReturnPct": 0.0,
                "trades": 0,
                "holding": "flat",
                "series": [],
            }

        best_series = sma(c, int(best_result["bestMa"]))
        best_result["latestMaValue"] = None if np.isnan(best_series[-1]) else round(float(best_series[-1]), 4)
        best_result["aboveBestMa"] = bool(
            best_result["latestMaValue"] is not None and float(c[-1]) >= float(best_result["latestMaValue"])
        )
        best_result["series"] = to_nullable_list(best_series)
        return best_result
