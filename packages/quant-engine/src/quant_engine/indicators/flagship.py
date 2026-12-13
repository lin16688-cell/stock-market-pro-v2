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
        active_target: float | None = None
        kd_diff = k_arr - d_arr

        # K-D positive peak sets targetPrice; 2*confirmBars+1 K window sets swingHigh/Low
        swing_high: float | None = None
        swing_low: float | None = None
        for i in range(2, n):
            if kd_diff[i - 1] > kd_diff[i - 2] and kd_diff[i - 1] > kd_diff[i] and kd_diff[i - 1] > 0:
                active_target = float(h[i - 1])
            target_line[i] = round(active_target, 4) if active_target is not None else None
            if (
                active_target is not None
                and c[i] > active_target
                and c[i - 1] <= active_target
                and k_arr[i] > d_arr[i]
            ):
                double_break[i] = True

            if i >= confirm * 2:
                piv = i - confirm
                win = k_arr[piv - confirm : piv + confirm + 1]
                if k_arr[piv] >= float(np.max(win)):
                    swing_high = float(c[piv])
                if k_arr[piv] <= float(np.min(win)):
                    swing_low = float(c[piv])

        if swing_high is None:
            swing_high = float(np.max(h[-min(n, 60) :]))
        if swing_low is None:
            swing_low = float(np.min(lo[-min(n, 60) :]))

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
    """Module 6: 3K Multi-Timeframe Entry Flow (1D outside-bar -> 1H breakout -> 5M impulse & retest)."""

    id = "mtf_3k"
    name = "3K 多週期進場流程"
    category = "signal"

    def default_params(self) -> dict[str, Any]:
        return {"lookback": 20, "retestTolPct": 0.2, "atrMult": 1.3, "adj": True}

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
                "refBuy": None,
            }

        atr14 = wilder_atr(h, lo, c, 14)
        lb = min(int(cfg["lookback"]), n - 2)
        retest_tol = float(cfg["retestTolPct"]) / 100.0
        atr_mult = float(cfg["atrMult"])

        # Step 1: 1D outside-bar bullish reversal (H > prevH & L < prevL & C > prevL) or swing low sweep
        step1_idx = -1
        for i in range(max(1, n - lb), n):
            is_outside_rev = h[i] > h[i - 1] and lo[i] < lo[i - 1] and c[i] > lo[i - 1]
            if is_outside_rev:
                step1_idx = i
        prior_low = float(np.min(lo[-lb - 2 : -2]))
        recent_low = float(np.min(lo[-3:]))
        step1 = step1_idx >= 0 or bool(recent_low < prior_low and c[-1] > prior_low)

        # Step 2: Breakout confirmation T2 = max(H, prevH)
        ref_idx = step1_idx if step1_idx >= 1 else n - 2
        t1 = float(h[ref_idx - 1])
        t2 = float(max(h[ref_idx], h[ref_idx - 1]))
        step2 = bool(
            step1 and (float(np.max(c[ref_idx:])) >= t1 or (lo[-2] <= recent_low * 1.005 and c[-2] > o[-2]))
        )

        # Step 3: 4-bar impulse (>=2 red bars & range >= 1.3 * ATR14) + retest zone refBuy*(1+0.2%)
        red_4 = sum(1 for k in range(n - 4, n) if c[k] > o[k])
        span_4 = float(np.max(h[n - 4 : n]) - np.min(lo[n - 4 : n]))
        atr_last = float(atr14[-1]) if not np.isnan(atr14[-1]) else float(c[-1]) * 0.015
        impulse_ok = red_4 >= 2 and span_4 >= atr_mult * atr_last
        ref_buy = float(lo[n - 4]) * (1.0 + retest_tol)
        step3 = bool(step2 and impulse_ok and c[-1] >= ref_buy and c[-1] > o[-1])

        return {
            "step1Direction": step1,
            "step2Sweep": step2,
            "step3Trigger": step3,
            "sweepLow": round(recent_low, 4),
            "refBuy": round(ref_buy, 4),
            "t1": round(t1, 4),
            "t2": round(t2, 4),
            "impulseRedBars": red_4,
        }


class BestAutoMaPlugin(IndicatorPlugin):
    """
    Module 7: V44 Auto Best Moving Average Optimizer (vectorized NumPy + Plateau Representative).
    Spec plateau rules: trades>=10, ret>=80% best, winRate>=best-5%, >=5 consecutive periods -> median.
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
            "usePlateau": True,
            "direction": "long",  # long | short | both
            "windowBars": 750,
            "startDate": None,
            "endDate": None,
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
                "isPlateau": False,
                "series": [],
            }

        min_p = max(2, int(cfg["minPeriod"]))
        max_p = min(int(cfg["maxPeriod"]), n - 5)
        step = max(1, int(cfg["step"]))
        opt_mode = int(cfg["optMode"]) if cfg.get("optMode") is not None else 1
        use_plateau = bool(cfg.get("usePlateau", True))
        direction = str(cfg.get("direction") or "long")

        # Optional custom start/end date slicing while keeping prior bars as MA warmup
        win_start = max(0, n - int(cfg["windowBars"]))
        win_end = n
        if cfg.get("startDate"):
            sd = str(cfg["startDate"])
            for i, b in enumerate(bars):
                if str(b.get("tradeDate", "")) >= sd:
                    win_start = i
                    break
        if cfg.get("endDate"):
            ed = str(cfg["endDate"])
            for i in range(n - 1, -1, -1):
                if str(bars[i].get("tradeDate", "")) <= ed:
                    win_end = i + 1
                    break

        csum = np.concatenate(([0.0], np.cumsum(c, dtype=np.float64)))
        candidates = list(range(min_p, max_p + 1, step))
        if not candidates:
            candidates = [min(20, max(2, n // 3))]

        evaluated: list[dict[str, Any]] = []

        for p in candidates:
            ma_arr = (csum[p:] - csum[:-p]) / p  # aligned to index p-1 .. n-1
            eval_start = max(win_start, p)
            if eval_start >= win_end - 1:
                continue

            pos = 0  # 0=flat, 1=long, -1=short
            entry = 0.0
            wins = 0
            trades = 0
            cum_ret = 1.0
            buy_idx: list[int] = []
            sell_idx: list[int] = []
            for idx in range(eval_start, win_end):
                ma_now = float(ma_arr[idx - p + 1])
                ma_prev = float(ma_arr[idx - p])
                c_now, c_prev = float(c[idx]), float(c[idx - 1])
                cross_up = c_now > ma_now and c_prev <= ma_prev
                cross_dn = c_now < ma_now and c_prev >= ma_prev

                if pos == 0:
                    if cross_up and direction in ("long", "both"):
                        pos = 1
                        entry = c_now
                        buy_idx.append(idx)
                    elif cross_dn and direction in ("short", "both"):
                        pos = -1
                        entry = c_now
                        sell_idx.append(idx)
                elif pos == 1 and cross_dn:
                    ret = (c_now - entry) / entry if entry > 0 else 0.0
                    cum_ret *= 1.0 + ret
                    trades += 1
                    if ret > 0:
                        wins += 1
                    sell_idx.append(idx)
                    if direction == "both":
                        pos = -1
                        entry = c_now
                    else:
                        pos = 0
                elif pos == -1 and cross_up:
                    ret = (entry - c_now) / entry if entry > 0 else 0.0
                    cum_ret *= 1.0 + ret
                    trades += 1
                    if ret > 0:
                        wins += 1
                    buy_idx.append(idx)
                    if direction == "both":
                        pos = 1
                        entry = c_now
                    else:
                        pos = 0

            last_px = float(c[win_end - 1])
            open_ret = 0.0
            if pos == 1 and entry > 0:
                open_ret = (last_px - entry) / entry
            elif pos == -1 and entry > 0:
                open_ret = (entry - last_px) / entry
            total_ret_pct = (cum_ret * (1.0 + open_ret) - 1.0) * 100.0
            win_rate = (wins / trades * 100.0) if trades > 0 else 0.0

            if opt_mode == 1:
                score = win_rate * 10.0 + total_ret_pct
            elif opt_mode == 2:
                score = total_ret_pct * 10.0 + win_rate
            else:
                score = win_rate * 0.5 + total_ret_pct * 0.5

            evaluated.append(
                {
                    "bestMa": p,
                    "winRate": round(win_rate, 2),
                    "wins": wins,
                    "losses": trades - wins,
                    "trades": trades,
                    "totalReturnPct": round(total_ret_pct, 2),
                    "openReturnPct": round(open_ret * 100.0, 2),
                    "holding": "long" if pos == 1 else ("short" if pos == -1 else "flat"),
                    "testedCount": len(candidates),
                    "score": score,
                    "buyMarkers": buy_idx[-20:],
                    "sellMarkers": sell_idx[-20:],
                }
            )

        if not evaluated:
            return {
                "bestMa": None,
                "winRate": 0.0,
                "totalReturnPct": 0.0,
                "trades": 0,
                "holding": "flat",
                "isPlateau": False,
                "series": [],
            }

        best_single = max(evaluated, key=lambda x: float(x["score"]))
        chosen = best_single
        is_plateau = False
        plateau_range: list[int] = []

        if use_plateau:
            best_ret = float(best_single["totalReturnPct"])
            best_wr = float(best_single["winRate"])
            ret_floor = best_ret * 0.8 if best_ret > 0 else best_ret * 1.2
            wr_floor = best_wr - 5.0
            qualifying = [
                e
                for e in evaluated
                if int(e["trades"]) >= 10
                and float(e["totalReturnPct"]) >= ret_floor
                and float(e["winRate"]) >= wr_floor
            ]
            # Find longest consecutive run by candidate step
            runs: list[list[dict[str, Any]]] = []
            cur_run: list[dict[str, Any]] = []
            for item in qualifying:
                if not cur_run or item["bestMa"] - cur_run[-1]["bestMa"] == step:
                    cur_run.append(item)
                else:
                    runs.append(cur_run)
                    cur_run = [item]
            if cur_run:
                runs.append(cur_run)
            valid_runs = [r for r in runs if len(r) >= 5]
            if valid_runs:
                longest = max(valid_runs, key=len)
                chosen = longest[len(longest) // 2]
                is_plateau = True
                plateau_range = [int(longest[0]["bestMa"]), int(longest[-1]["bestMa"])]

        result = {k: v for k, v in chosen.items() if k != "score"}
        result["isPlateau"] = is_plateau
        result["plateauRange"] = plateau_range
        best_series = sma(c, int(result["bestMa"]))
        result["latestMaValue"] = None if np.isnan(best_series[-1]) else round(float(best_series[-1]), 4)
        result["aboveBestMa"] = bool(
            result["latestMaValue"] is not None and float(c[-1]) >= float(result["latestMaValue"])
        )
        result["series"] = to_nullable_list(best_series)
        return result
