"""6 Subchart plugins: VOL, MACD, RSI, TOWER (9-state), 2026-BBP+RSI, RS-MACD (74 rules)."""

from __future__ import annotations

from typing import Any

import numpy as np

from ..primitives import ema, extract_ohlcv, macd, sma, to_nullable_list, wilder_rsi
from ..registry import IndicatorPlugin


class VolumePlugin(IndicatorPlugin):
    id = "vol"
    name = "成交量 (VOL)"
    category = "subchart"

    def default_params(self) -> dict[str, Any]:
        return {"vma1": 5, "vma2": 10}

    def compute(self, bars: list[dict[str, Any]], params: dict[str, Any] | None = None) -> dict[str, Any]:
        cfg = {**self.default_params(), **(params or {})}
        _, _, _, _, v = extract_ohlcv(bars, adj=False)
        return {
            "volume": to_nullable_list(v, decimals=2),
            "vma1": to_nullable_list(sma(v, int(cfg["vma1"])), decimals=2),
            "vma2": to_nullable_list(sma(v, int(cfg["vma2"])), decimals=2),
        }


class MacdPlugin(IndicatorPlugin):
    id = "macd"
    name = "MACD"
    category = "subchart"

    def default_params(self) -> dict[str, Any]:
        return {"fast": 12, "slow": 26, "signal": 9, "adj": True}

    def compute(self, bars: list[dict[str, Any]], params: dict[str, Any] | None = None) -> dict[str, Any]:
        cfg = {**self.default_params(), **(params or {})}
        _, _, _, c, _ = extract_ohlcv(bars, adj=bool(cfg["adj"]))
        dif, dea, osc = macd(c, int(cfg["fast"]), int(cfg["slow"]), int(cfg["signal"]))
        return {
            "dif": to_nullable_list(dif),
            "dea": to_nullable_list(dea),
            "osc": to_nullable_list(osc),
        }


class RsiPlugin(IndicatorPlugin):
    id = "rsi"
    name = "RSI"
    category = "subchart"

    def default_params(self) -> dict[str, Any]:
        return {"period1": 6, "period2": 12, "adj": True}

    def compute(self, bars: list[dict[str, Any]], params: dict[str, Any] | None = None) -> dict[str, Any]:
        cfg = {**self.default_params(), **(params or {})}
        _, _, _, c, _ = extract_ohlcv(bars, adj=bool(cfg["adj"]))
        return {
            "rsi1": to_nullable_list(wilder_rsi(c, int(cfg["period1"])), decimals=2),
            "rsi2": to_nullable_list(wilder_rsi(c, int(cfg["period2"])), decimals=2),
        }


class TowerPlugin(IndicatorPlugin):
    """Full 9-state Tower Line (寶塔線) aligned with 06-indicators.js (fixes v1 5-state collapse)."""

    id = "tower"
    name = "寶塔線 (TOWER)"
    category = "subchart"

    def default_params(self) -> dict[str, Any]:
        return {"len": 3, "mode": 1, "maLen": 5, "trendMALen": 20, "adj": True}

    def compute(self, bars: list[dict[str, Any]], params: dict[str, Any] | None = None) -> dict[str, Any]:
        cfg = {**self.default_params(), **(params or {})}
        o, h, lo, c, _ = extract_ohlcv(bars, adj=bool(cfg["adj"]))
        n = len(c)
        if n == 0:
            return {"items": []}

        length = max(1, int(cfg["len"]))
        mode = int(cfg["mode"])
        ma_arr = sma(c, int(cfg["maLen"]))
        tr_arr = sma(c, int(cfg["trendMALen"]))

        items: list[dict[str, Any]] = []
        for i in range(n):
            ci, oi = float(c[i]), float(o[i])
            if i == 0:
                trend = 1 if ci >= oi else -1
                bar_top = max(oi, ci)
                bar_bot = min(oi, ci)
            else:
                prev = items[i - 1]
                prev_c = float(c[i - 1])
                lb = min(length, i)
                if mode == 1:
                    ref_high = float(np.max(c[i - lb : i]))
                    ref_low = float(np.min(c[i - lb : i]))
                elif mode == 2:
                    ref_high = float(np.max(h[i - lb : i]))
                    ref_low = float(np.min(lo[i - lb : i]))
                else:
                    ref_high = max(items[i - j]["barTop"] for j in range(1, lb + 1))
                    ref_low = min(items[i - j]["barBot"] for j in range(1, lb + 1))

                if prev["trend"] == 1:
                    trend = -1 if ci < ref_low else 1
                else:
                    trend = 1 if ci > ref_high else -1

                if ci != prev_c:
                    bar_top = max(ci, prev_c)
                    bar_bot = min(ci, prev_c)
                else:
                    bar_top = prev["barTop"]
                    bar_bot = prev["barBot"]

            t_open = bar_bot if trend == 1 else bar_top
            t_close = bar_top if trend == 1 else bar_bot
            t_high = bar_top
            t_low = bar_bot
            t_ma = None if np.isnan(ma_arr[i]) else round(float(ma_arr[i]), 4)
            t_trend_ma = None if np.isnan(tr_arr[i]) else round(float(tr_arr[i]), 4)

            state_code = 0
            flip_red = False
            flip_green = False
            is_best_buy = False
            is_best_tp = False
            is_best_tp_first = False
            is_best_clear = False
            is_best_clear_first = False

            if i > 0:
                prev = items[i - 1]
                flip_red = trend == 1 and prev["trend"] == -1
                flip_green = trend == -1 and prev["trend"] == 1

                ma_now = t_ma if t_ma is not None else ci
                ma_prev = prev["tMA"] if prev["tMA"] is not None else float(c[i - 1])
                tr_now = t_trend_ma if t_trend_ma is not None else ci
                tr_prev = prev["tTrendMA"] if prev["tTrendMA"] is not None else float(c[i - 1])

                is_pullback = ((ci < ma_now) and (ma_now > tr_now) and (ma_now < ma_prev)) or (
                    (trend == -1) and (ci <= ma_now) and (tr_now > tr_prev)
                )
                is_rebound = (not is_pullback) and (
                    ((trend == 1) and (ci >= ma_now) and (tr_now < tr_prev))
                    or ((ci >= ma_now) and (ma_now < tr_now) and (ma_now > ma_prev) and (tr_now > tr_prev))
                    or (
                        (ci >= ma_now)
                        and (ci >= tr_now)
                        and (ma_now < tr_now)
                        and (ma_now > ma_prev)
                        and (tr_now < tr_prev)
                    )
                )
                is_buy = (
                    (not is_pullback)
                    and (not is_rebound)
                    and (
                        ((ci > ma_now) and (ci > tr_now) and (ma_now > ma_prev) and (tr_now > tr_prev))
                        or ((ci >= ma_now) and (ma_now > tr_now) and (tr_now > tr_prev))
                    )
                )
                is_sell = (
                    (not is_pullback)
                    and (not is_rebound)
                    and (ci < ma_now)
                    and (ci < tr_now)
                    and (ma_now < ma_prev)
                )

                if is_pullback:
                    state_code = 3
                elif is_rebound:
                    state_code = 4
                elif is_buy:
                    state_code = 1
                elif is_sell:
                    state_code = 2
                elif ma_now > tr_now:
                    state_code = 5 if ci >= ma_now else (6 if ci >= tr_now else 7)
                else:
                    state_code = 8 if ci >= ma_now else 9

                is_best_buy = (
                    (trend == 1) and (t_high > prev["tHigh"]) and (t_high > ma_now) and (t_high > tr_now)
                )
                is_best_tp = (trend == -1) and (ci < ma_now) and (ma_now < ma_prev)
                is_best_tp_first = is_best_tp and (not prev["isBestTakeProfit"])
                is_best_clear = (state_code == 2) and (trend == -1) and (tr_now < tr_prev)
                is_best_clear_first = is_best_clear and (not prev["isBestClearSell"])

            items.append(
                {
                    "trend": trend,
                    "barTop": round(bar_top, 4),
                    "barBot": round(bar_bot, 4),
                    "tOpen": round(t_open, 4),
                    "tHigh": round(t_high, 4),
                    "tLow": round(t_low, 4),
                    "tClose": round(t_close, 4),
                    "tMA": t_ma,
                    "tTrendMA": t_trend_ma,
                    "stateCode": state_code,
                    "flipRed": flip_red,
                    "flipGreen": flip_green,
                    "isBestBuy": is_best_buy,
                    "isBestTakeProfit": is_best_tp,
                    "isBestTakeProfitFirst": is_best_tp_first,
                    "isBestClearSell": is_best_clear,
                    "isBestClearSellFirst": is_best_clear_first,
                }
            )
        return {"items": items}


class BbpRsiPlugin(IndicatorPlugin):
    """2026-牛熊力道指標 (BBP + RSI resonance) aligned with 06-indicators.js:1519-1598."""

    id = "bbp_rsi"
    name = "2026-牛熊力道指標"
    category = "subchart"

    def default_params(self) -> dict[str, Any]:
        return {
            "len1": 5,
            "len2": 20,
            "rsiLen": 5,
            "rsiLen2": 20,
            "rsiNeutral": 50.0,
            "lookback": 20,
            "adj": True,
        }

    def compute(self, bars: list[dict[str, Any]], params: dict[str, Any] | None = None) -> dict[str, Any]:
        cfg = {**self.default_params(), **(params or {})}
        _, h, lo, c, _ = extract_ohlcv(bars, adj=bool(cfg["adj"]))
        n = len(c)
        if n == 0:
            return {"items": []}

        len1 = max(1, int(cfg["len1"]))
        len2 = max(1, int(cfg["len2"]))
        lookback = max(1, int(cfg["lookback"]))
        rsi_neutral = float(cfg["rsiNeutral"])

        r1 = wilder_rsi(c, int(cfg["rsiLen"]))
        r2 = wilder_rsi(c, int(cfg["rsiLen2"]))
        ema_val = ema(c, len2)
        bull_p = h - ema_val
        bear_p = lo - ema_val
        bbp_diff = bull_p + bear_p
        bbp_s = ema(bbp_diff, len1)
        bbp_l = ema(bbp_diff, len2)
        bbp_pct = np.where(ema_val != 0.0, (bbp_diff / ema_val) * 100.0, 0.0)

        items: list[dict[str, Any]] = []
        for i in range(n):
            start = max(0, i - lookback + 1)
            max_bbp = float(np.max(np.abs(bbp_pct[start : i + 1])))
            auto_sens = (40.0 / max_bbp) if max_bbp != 0.0 else 1.0
            bbp_as_rsi = 50.0 + float(bbp_pct[i]) * auto_sens
            r1_i, r2_i = float(r1[i]), float(r2[i])
            prev_sd = items[i - 1] if i > 0 else None
            prev_bull = float(bull_p[i - 1]) if i > 0 else float(bull_p[i])
            prev_as = prev_sd["bbpAsRsi"] if prev_sd else bbp_as_rsi
            prev_r1 = prev_sd["rsi1"] if prev_sd else r1_i

            plot11 = r1_i > 50.0 and bbp_as_rsi > 50.0
            plot12 = i > 0 and float(bull_p[i]) > prev_bull and r1_i > 50.0 and bbp_as_rsi > prev_as
            plot14 = r1_i > r2_i and bbp_as_rsi > 50.0
            plot20 = (
                i > 0
                and float(c[i]) > float(ema_val[i])
                and bbp_as_rsi > 50.0
                and bbp_as_rsi > prev_as
                and r1_i > rsi_neutral
            )
            plot21 = (
                i > 0
                and float(c[i]) < float(ema_val[i])
                and bbp_as_rsi < 50.0
                and bbp_as_rsi < prev_as
                and r1_i < rsi_neutral
            )
            cond1 = i > 0 and (
                (r1_i > prev_r1 and bbp_as_rsi > prev_as)
                or ((r1_i > 50.0 or bbp_as_rsi > 50.0) and r1_i > prev_r1)
            )
            cond2 = (
                (not cond1)
                and i > 0
                and (
                    (r1_i > prev_r1 and bbp_as_rsi > prev_as)
                    or ((r1_i < 50.0 or bbp_as_rsi < 50.0) and r1_i < prev_r1)
                )
            )
            items.append(
                {
                    "rsi1": round(r1_i, 2),
                    "rsi2": round(r2_i, 2),
                    "bbpAsRsi": round(bbp_as_rsi, 2),
                    "bullPower": round(float(bull_p[i]), 4),
                    "bearPower": round(float(bear_p[i]), 4),
                    "bbpSAvg": round(float(bbp_s[i]), 4),
                    "bbpLAvg": round(float(bbp_l[i]), 4),
                    "plot11": plot11,
                    "plot12": plot12,
                    "plot14": plot14,
                    "plot20": plot20,
                    "plot21": plot21,
                    "cond1": cond1,
                    "cond2": cond2,
                }
            )
        return {"items": items}


class RsMacdPlugin(IndicatorPlugin):
    """
    Full 74-condition RS-MACD state machine aligned 100% with 06-indicators.js:1395-1516.
    Fixes v1 backend bug where 28 conditions were omitted, causing false fl[60]/fl[64] triggers.
    """

    id = "rs_macd"
    name = "RS-MACD 多空動能 (74條件)"
    category = "subchart"

    def default_params(self) -> dict[str, Any]:
        return {
            "fastLen": 6,
            "slowLen": 38,
            "macdLen": 64,
            "rsiShortLen": 5,
            "rsiLongLen": 60,
            "shortPeakLen": 5,
            "adj": True,
        }

    def compute(self, bars: list[dict[str, Any]], params: dict[str, Any] | None = None) -> dict[str, Any]:
        cfg = {**self.default_params(), **(params or {})}
        _, h, lo, c, _ = extract_ohlcv(bars, adj=bool(cfg["adj"]))
        n = len(c)
        if n == 0:
            return {"items": []}

        # Spec-aligned weighted close (High + Low + 2*Close) / 4 for RS-MACD
        weighted_c = (h + lo + 2.0 * c) / 4.0
        dif_arr, macd_arr, _ = macd(weighted_c, int(cfg["fastLen"]), int(cfg["slowLen"]), int(cfg["macdLen"]))
        osc_arr = dif_arr - macd_arr
        rs_arr = wilder_rsi(c, int(cfg["rsiShortLen"]))
        rl_arr = wilder_rsi(c, int(cfg["rsiLongLen"]))
        peak_len = max(1, int(cfg["shortPeakLen"]))

        items: list[dict[str, Any]] = []
        for i in range(n):
            r_s = float(rs_arr[i])
            r_l = float(rl_arr[i])
            ov = float(osc_arr[i])
            p_s = float(rs_arr[i - 1]) if i > 0 else r_s
            p2_s = float(rs_arr[i - 2]) if i > 1 else p_s
            p_l = float(rl_arr[i - 1]) if i > 0 else r_l
            p2_l = float(rl_arr[i - 2]) if i > 1 else p_l
            po = float(osc_arr[i - 1]) if i > 0 else ov
            p2o = float(osc_arr[i - 2]) if i > 1 else po

            start_pk = max(0, i - peak_len)
            prev_peak = float(np.max(rs_arr[start_pk:i])) if i > start_pk else r_s
            s_gt_pk = r_s > prev_peak

            s_gt_l, s_lt_l = r_s > r_l, r_s < r_l
            s_up, s_dn, s_eq = r_s > p_s, r_s < p_s, abs(r_s - p_s) < 1e-6
            l_up, l_dn, l_eq = r_l > p_l, r_l < p_l, abs(r_l - p_l) < 1e-6
            s_gt50, s_lt50 = r_s > 50.0, r_s < 50.0
            l_gt50, l_lt50 = r_l > 50.0, r_l < 50.0
            o_pos, o_neg, o_up = ov > 0.0, ov < 0.0, ov > po

            if o_pos and o_up:
                osc_type = 3
            elif o_pos and not o_up:
                osc_type = 4
            elif o_neg and o_up:
                osc_type = 5
            elif o_neg and not o_up:
                osc_type = 6
            else:
                osc_type = 0

            f = [False] * 75
            f[1] = s_gt_l and (s_up and s_gt50) and (l_up and l_gt50) and (o_pos and o_up)
            f[2] = s_lt_l and (s_up and s_gt50) and (l_up and l_gt50) and (o_neg and o_up)
            f[3] = s_gt_l and (s_up and s_gt50) and (l_up and l_gt50) and (o_neg and o_up)
            f[4] = s_gt_l and (s_dn and s_gt50) and (l_dn and l_gt50) and (o_pos and o_up)
            f[5] = s_gt_l and (s_dn and s_gt50) and (l_dn and l_gt50) and (o_pos and not o_up)
            f[6] = s_lt_l and (s_dn and s_lt50) and (l_dn and l_gt50) and (o_pos and not o_up)
            f[7] = s_lt_l and (s_dn and s_gt50) and (l_dn and l_gt50) and (o_pos and o_up)
            f[8] = s_gt_l and (s_dn and s_gt50) and (l_dn and l_gt50) and (o_neg and o_up)
            f[9] = s_lt_l and (s_dn and s_lt50) and (l_dn and l_gt50) and (o_neg and not o_up)
            f[10] = s_lt_l and (s_up and s_lt50) and (l_up and l_gt50) and (o_neg and not o_up)

            f[11] = s_lt_l and (s_up and s_lt50) and (l_up and l_gt50) and (o_pos and not o_up)
            f[12] = s_lt_l and (s_dn and s_lt50) and (l_dn and l_lt50) and (o_neg and not o_up)
            f[13] = s_lt_l and (s_up and s_lt50) and (l_up and l_lt50) and (o_neg and o_up)
            f[14] = s_lt_l and (s_dn and p_s > 50 and s_lt50) and (l_dn and l_lt50) and (o_neg and o_up)
            f[15] = s_lt_l and (s_dn and p_s > 50 and s_lt50) and (l_dn and l_gt50) and (o_neg and o_up)
            f[16] = (
                s_gt_l
                and (s_up and p_s < 50 and s_gt50 and s_gt_pk)
                and (l_up and l_lt50)
                and (o_neg and o_up)
            )
            f[17] = s_lt_l and (s_up and s_lt50) and (l_up and l_lt50) and (o_neg and not o_up)
            f[18] = s_lt_l and (s_dn and s_gt50) and (l_dn and l_gt50) and (o_pos and not o_up)
            f[19] = s_lt_l and (s_up and s_gt50) and (l_up and l_gt50) and (o_neg and not o_up)
            f[20] = s_lt_l and (s_up and s_lt50) and (l_up and l_gt50) and (o_neg and o_up)

            f[21] = s_lt_l and (s_dn and s_gt50) and (l_dn and l_gt50) and (o_neg and o_up)
            f[22] = s_lt_l and (s_up and s_gt50) and (l_up and l_gt50) and (o_pos and not o_up)
            f[23] = s_lt_l and (s_dn and s_gt50) and (l_dn and l_gt50) and (o_neg and not o_up)
            f[24] = s_gt_l and (s_up and s_gt50) and (l_up and l_gt50) and (o_pos and not o_up)
            f[25] = s_lt_l and (s_up and s_gt50) and (l_up and l_gt50) and (o_pos and o_up)
            f[26] = (
                (p_s < r_l and s_gt_l) and (s_up and s_gt50) and (l_up and l_gt50) and (o_neg and not o_up)
            )
            f[27] = s_gt_l and (s_dn and p_s > 50 and s_lt50) and (l_dn and l_lt50) and (o_neg and o_up)
            f[28] = s_lt_l and (s_dn and s_lt50) and (l_dn and l_lt50) and (o_neg and o_up)
            f[29] = s_lt_l and (s_dn and s_lt50) and (l_dn and l_lt50) and (o_pos and not o_up)
            f[30] = s_lt_l and (s_dn and s_lt50) and (l_dn and l_gt50) and (o_neg and o_up)

            f[31] = s_lt_l and (s_eq and s_lt50) and ((l_dn or l_eq) and l_gt50) and (o_neg and not o_up)
            f[32] = s_gt_l and (s_up and s_gt50 and s_gt_pk) and (l_up and l_lt50) and (o_neg and o_up)
            f[33] = s_gt_l and (s_dn and s_gt50) and (l_dn and l_lt50) and (o_neg and o_up)
            f[34] = s_gt_l and (s_up and s_gt50) and (l_up and l_lt50) and (o_pos and o_up)
            f[35] = s_gt_l and (s_dn and s_gt50) and (l_dn and l_lt50) and (o_pos and o_up)
            f[36] = s_gt_l and (s_up and s_gt50) and (l_up and l_lt50) and (o_pos and not o_up)
            f[37] = s_gt_l and (s_up and s_lt50) and (l_up and l_lt50) and (o_neg and o_up)
            f[38] = (p_s > r_l and s_lt_l) and (s_dn and s_lt50) and (l_dn and l_gt50) and (o_pos and o_up)
            f[39] = (
                s_lt_l and ((s_up or s_eq) and s_gt50) and ((l_up or l_eq) and l_gt50) and (o_pos and o_up)
            )
            f[40] = s_gt_l and (s_eq and p_s > p2_s and s_gt50) and (l_eq and l_gt50) and (o_pos and o_up)

            f[41] = s_lt_l and (s_up and p_s < p2_s and s_lt50) and (l_up and l_lt50) and (o_pos and not o_up)
            f[42] = (
                s_gt_l
                and (s_dn and p_s > p2_s and s_lt50)
                and (l_dn and p_l > p2_l and l_lt50)
                and (o_pos and not o_up)
            )
            f[43] = (
                s_lt_l
                and (s_up and p_s < p2_s and s_lt50)
                and (l_up and p_l < p2_l and l_lt50)
                and (o_pos and o_up)
            )
            f[44] = s_gt_l and (s_up and s_lt50) and (l_up and l_lt50) and (o_pos and o_up)
            f[45] = s_gt_l and (s_dn and s_lt50) and (l_dn and l_lt50) and (o_pos and o_up)
            f[46] = s_lt_l and (s_dn and s_lt50) and (l_dn and l_lt50) and (o_pos and o_up)
            f[47] = s_gt_l and (s_dn and s_lt50) and (l_dn and l_lt50) and (o_pos and not o_up)
            f[48] = (
                s_gt_l
                and (s_up and p2_s > p_s and s_lt50)
                and (l_up and p2_l > p_l and l_lt50)
                and (o_pos and not o_up)
            )
            f[49] = s_gt_l and (s_dn and s_gt50) and (l_dn and l_lt50) and (o_pos and not o_up)
            f[50] = s_lt_l and (s_eq and s_lt50) and (l_eq and l_lt50) and (o_pos and not o_up)

            f[51] = s_gt_l and (s_up and p_s < r_l and s_gt_l) and (l_up and l_lt50) and (o_pos and not o_up)
            f[52] = s_lt_l and (r_s > p2_s and s_lt50) and (r_l > p2_l and l_lt50) and (o_pos and not o_up)
            f[53] = s_gt_l and (s_dn and s_lt50) and (l_dn and l_lt50) and (o_neg and o_up)
            f[54] = (s_dn or s_eq) and (p_s < p2_s and s_gt50) and (l_lt50 and l_dn) and (o_pos and o_up)
            f[55] = (s_eq and s_lt50) and (l_lt50 and l_eq) and (o_pos and o_up)
            f[56] = (s_eq and s_lt50) and (l_lt50 and l_eq) and (o_neg and o_up)
            f[57] = s_lt_l and (s_eq and s_lt50) and (l_lt50 and l_eq) and (o_neg and not o_up)
            f[58] = (s_eq and s_gt50) and (l_lt50 and l_eq) and (o_pos and o_up)
            f[59] = s_gt_l and (s_dn and s_gt50) and (l_dn and l_gt50) and (o_neg and not o_up)

            f[61] = s_gt50 and l_gt50 and s_gt_l and s_eq and l_eq and o_pos and not o_up
            f[62] = s_gt50 and l_gt50 and s_gt_l and s_eq and l_eq and o_neg and o_up
            f[63] = s_lt50 and l_gt50 and s_lt_l and s_eq and l_eq and o_neg and o_up
            f[65] = (
                (p_s < 50)
                and (p_s < r_l)
                and s_gt50
                and s_gt_l
                and l_gt50
                and l_up
                and s_up
                and o_pos
                and not o_up
            )
            f[66] = s_gt50 and l_gt50 and s_lt_l and s_eq and l_eq and o_pos and not o_up
            f[67] = s_lt_l and s_lt50 and l_gt50 and s_eq and l_eq and o_pos and not o_up
            f[68] = s_gt_l and s_gt50 and l_gt50 and s_eq and l_eq and o_pos and o_up
            f[69] = s_gt_l and s_gt50 and l_lt50 and s_eq and l_eq and o_neg and o_up
            f[70] = s_lt_l and s_gt50 and l_gt50 and s_eq and l_eq and o_neg and o_up
            f[71] = s_gt_l and s_gt50 and l_gt50 and s_eq and l_eq and o_neg and not o_up
            f[72] = s_gt_l and s_lt50 and l_lt50 and s_up and l_up and o_neg and not o_up
            f[73] = (
                s_lt_l and s_lt50 and l_lt50 and s_up and l_up and o_pos and (po < 0) and o_up and (po < p2o)
            )
            f[74] = s_lt_l and s_lt50 and l_lt50 and s_up and l_up and o_pos and o_up and (po < p2o)

            has_any_prev = any(f[k] for k in range(1, 75) if k not in (60, 64))
            f[60] = s_gt_l and s_gt50 and l_lt50 and s_up and l_up and o_neg and o_up and not has_any_prev
            f[64] = (
                s_gt_l
                and s_gt50
                and l_gt50
                and s_up
                and l_up
                and o_pos
                and not o_up
                and not has_any_prev
                and not f[60]
            )

            items.append(
                {
                    "dif": round(float(dif_arr[i]), 4),
                    "macd": round(float(macd_arr[i]), 4),
                    "osc": round(ov, 4),
                    "oscType": osc_type,
                    "rsiShort": round(r_s, 2),
                    "rsiLong": round(r_l, 2),
                    "conds": [k for k in range(1, 75) if f[k]],
                }
            )
        return {"items": items}
