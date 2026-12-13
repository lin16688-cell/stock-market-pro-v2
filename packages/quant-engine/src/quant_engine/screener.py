"""Full-market 60-condition screener and point-in-time backtest evaluator (with Alpha summary)."""

from __future__ import annotations

from typing import Any

import numpy as np

from .engine import QuantEngine
from .primitives import extract_ohlcv, sma

# All 60 condition tags aligned 100% with v1 SCREENER_CONDITION_LABELS
SCREENER_CONDITIONS: list[dict[str, str]] = [
    # SuperTrend (4)
    {"id": "st_bull", "group": "SuperTrend", "label": "SuperTrend 多方趨勢", "side": "bull"},
    {"id": "st_flip_buy", "group": "SuperTrend", "label": "SuperTrend 翻多買訊", "side": "bull"},
    {"id": "st_bear", "group": "SuperTrend", "label": "SuperTrend 空方趨勢", "side": "bear"},
    {"id": "st_flip_sell", "group": "SuperTrend", "label": "SuperTrend 翻空賣訊", "side": "bear"},
    # KDJ 波段 (3)
    {"id": "kdj_double_break", "group": "KDJ波段", "label": "KDJ 雙重突破", "side": "bull"},
    {"id": "kdj_above_target", "group": "KDJ波段", "label": "站上 KDJ 目標線", "side": "bull"},
    {"id": "kdj_below_target", "group": "KDJ波段", "label": "跌破 KDJ 目標線", "side": "bear"},
    # 昨收步進 (2)
    {"id": "step_up2", "group": "昨收步進", "label": "漲幅突破 +2% 步進", "side": "bull"},
    {"id": "step_dn2", "group": "昨收步進", "label": "跌幅跌破 -2% 步進", "side": "bear"},
    # Ehlers USMA (2)
    {"id": "us_bull", "group": "Ehlers USMA", "label": "USMA 短>中>長 多排", "side": "bull"},
    {"id": "us_bear", "group": "Ehlers USMA", "label": "USMA 短<中<長 空排", "side": "bear"},
    # WMA/EMA 共振 (4)
    {"id": "wma_cond_bull", "group": "WMA/EMA共振", "label": "WMA/EMA 多方共振", "side": "bull"},
    {"id": "wma_dist_bull", "group": "WMA/EMA共振", "label": "收盤站上 WMA 快線", "side": "bull"},
    {"id": "wma_cond_bear", "group": "WMA/EMA共振", "label": "WMA/EMA 空方共振", "side": "bear"},
    {"id": "wma_dist_bear", "group": "WMA/EMA共振", "label": "收盤跌破 WMA 快線", "side": "bear"},
    # 雙河流與多週期 (6)
    {"id": "river_bull", "group": "雙河流", "label": "短河在長河之上", "side": "bull"},
    {"id": "river_buy_sig", "group": "雙河流", "label": "河流多頭買訊", "side": "bull"},
    {"id": "river_dw_reso", "group": "雙河流", "label": "日/週雙河共振", "side": "bull"},
    {"id": "river_dwm_reso", "group": "雙河流", "label": "日/週/月三河共振", "side": "bull"},
    {"id": "river_bear", "group": "雙河流", "label": "短河在長河之下", "side": "bear"},
    {"id": "river_sell_sig", "group": "雙河流", "label": "河流空頭賣訊", "side": "bear"},
    # 7 大趨勢區塊 (6)
    {"id": "trend_1_strong_bull", "group": "趨勢區塊", "label": "區塊1 強多主升", "side": "bull"},
    {"id": "trend_2_pullback", "group": "趨勢區塊", "label": "區塊2 多頭回測", "side": "bull"},
    {"id": "trend_6_bear_to_bull", "group": "趨勢區塊", "label": "區塊6 空轉多觀察", "side": "bull"},
    {"id": "trend_4_strong_bear", "group": "趨勢區塊", "label": "區塊7 強空主跌", "side": "bear"},
    {"id": "trend_3_bull_rev", "group": "趨勢區塊", "label": "區塊3 多頭整理轉弱", "side": "bear"},
    {"id": "trend_7_entangle", "group": "趨勢區塊", "label": "區塊4 河道糾結盤整", "side": "neutral"},
    # ATR 軌道 (2)
    {"id": "atr_bull", "group": "ATR軌道", "label": "站上 ATR 多方止損", "side": "bull"},
    {"id": "atr_bear", "group": "ATR軌道", "label": "跌破 ATR 空方止損", "side": "bear"},
    # 最佳均線 V44 (5)
    {"id": "bestma_above", "group": "V44最佳均線", "label": "站上最佳均線", "side": "bull"},
    {"id": "bestma_cross_up", "group": "V44最佳均線", "label": "剛突破最佳均線", "side": "bull"},
    {"id": "bestma_plateau_bull", "group": "V44最佳均線", "label": "高原代表＋多單持倉", "side": "bull"},
    {"id": "bestma_below", "group": "V44最佳均線", "label": "跌破最佳均線", "side": "bear"},
    {"id": "bestma_cross_dn", "group": "V44最佳均線", "label": "剛跌破最佳均線", "side": "bear"},
    # 主圖均線 (4)
    {"id": "ma_bull_align", "group": "主圖均線", "label": "MA5>MA10>MA20 多排", "side": "bull"},
    {"id": "ma_golden_cross", "group": "主圖均線", "label": "MA5 上穿 MA20 金叉", "side": "bull"},
    {"id": "ma_bear_align", "group": "主圖均線", "label": "MA5<MA10<MA20 空排", "side": "bear"},
    {"id": "ma_death_cross", "group": "主圖均線", "label": "MA5 下穿 MA20 死叉", "side": "bear"},
    # 成交量 (2)
    {"id": "vol_expand", "group": "成交量", "label": "成交量放大 (>1.5x VMA5)", "side": "bull"},
    {"id": "vol_shrink", "group": "成交量", "label": "成交量萎縮 (<0.6x VMA5)", "side": "neutral"},
    # MACD (4)
    {"id": "macd_bull", "group": "MACD", "label": "MACD 紅柱多方", "side": "bull"},
    {"id": "macd_golden", "group": "MACD", "label": "MACD 金叉翻紅", "side": "bull"},
    {"id": "macd_bear", "group": "MACD", "label": "MACD 綠柱空方", "side": "bear"},
    {"id": "macd_death", "group": "MACD", "label": "MACD 死叉翻綠", "side": "bear"},
    # RSI (3)
    {"id": "rsi_bull", "group": "RSI", "label": "RSI(6) > 50 多方", "side": "bull"},
    {"id": "rsi_oversold", "group": "RSI", "label": "RSI(6) < 30 超賣", "side": "bull"},
    {"id": "rsi_overbought", "group": "RSI", "label": "RSI(6) > 70 超買", "side": "bear"},
    # 寶塔線 (6)
    {"id": "tower_red", "group": "寶塔線", "label": "寶塔線紅柱", "side": "bull"},
    {"id": "tower_flip_red", "group": "寶塔線", "label": "寶塔線翻紅", "side": "bull"},
    {"id": "tower_best_buy", "group": "寶塔線", "label": "寶塔最佳買點", "side": "bull"},
    {"id": "tower_green", "group": "寶塔線", "label": "寶塔線綠柱", "side": "bear"},
    {"id": "tower_flip_green", "group": "寶塔線", "label": "寶塔線翻綠", "side": "bear"},
    {"id": "tower_take_profit", "group": "寶塔線", "label": "寶塔停利／清倉訊號", "side": "bear"},
    # 牛熊力道 BBP+RSI (4)
    {"id": "bbp_sync_bull", "group": "牛熊力道", "label": "牛熊力道同步強多(Plot11)", "side": "bull"},
    {"id": "bbp_entry_buy", "group": "牛熊力道", "label": "牛熊力道進場買點(Plot20)", "side": "bull"},
    {"id": "bbp_common_buy", "group": "牛熊力道", "label": "牛熊力道共振買(Plot14)", "side": "bull"},
    {"id": "bbp_exit_sell", "group": "牛熊力道", "label": "牛熊力道空方轉弱(Plot21)", "side": "bear"},
    # RS-MACD (3)
    {"id": "rsmacd_bull", "group": "RS-MACD", "label": "RS-MACD OSC>0 且擴張", "side": "bull"},
    {
        "id": "rsmacd_super_buy",
        "group": "RS-MACD",
        "label": "RS-MACD 強力多訊(條件1/16/32/60)",
        "side": "bull",
    },
    {"id": "rsmacd_bear", "group": "RS-MACD", "label": "RS-MACD OSC<0 且擴大", "side": "bear"},
]


def evaluate_60_conditions(
    bars: list[dict[str, Any]],
    ind: dict[str, Any],
    *,
    adj: bool = True,
) -> dict[str, bool]:
    """Compute all 60 boolean condition flags for a symbol's latest bar."""
    _, _, _, c, v = extract_ohlcv(bars, adj=adj)
    n = len(c)
    if n < 5:
        return {item["id"]: False for item in SCREENER_CONDITIONS}

    c_now, c_prev = float(c[-1]), float(c[-2])
    chg_pct = ((c_now - c_prev) / c_prev * 100.0) if c_prev > 0 else 0.0

    ma5, ma10, ma20 = sma(c, 5), sma(c, 10), sma(c, 20)
    vma5 = sma(v, 5)

    st = ind.get("supertrend", {})
    kdj = ind.get("kdj_swing", {})
    usma = ind.get("usma", {})
    wma_r = ind.get("wma_reso", {})
    river = ind.get("double_river", {})
    atr_t = ind.get("atr_trail", {})
    bma = ind.get("best_auto_ma", {})
    macd_d = ind.get("macd", {})
    rsi_d = ind.get("rsi", {})
    tower_items = ind.get("tower", {}).get("items", [])
    bbp_items = ind.get("bbp_rsi", {}).get("items", [])
    rs_items = ind.get("rs_macd", {}).get("items", [])

    st_t = st.get("trend", [0])[-1] if st.get("trend") else 0
    kdj_tl = kdj.get("targetLine", [None])[-1] if kdj.get("targetLine") else None
    us_s = usma.get("short", [None])[-1] if usma.get("short") else None
    us_m = usma.get("med", [None])[-1] if usma.get("med") else None
    us_l = usma.get("long", [None])[-1] if usma.get("long") else None
    wf = wma_r.get("wmaFast", [None])[-1] if wma_r.get("wmaFast") else None
    r_s = river.get("smaShort", [None])[-1] if river.get("smaShort") else None
    r_l = river.get("emaLong", [None])[-1] if river.get("emaLong") else None
    r_s_prev = river.get("smaShort", [None, None])[-2] if len(river.get("smaShort", [])) >= 2 else None
    r_l_prev = river.get("emaLong", [None, None])[-2] if len(river.get("emaLong", [])) >= 2 else None
    tb = river.get("trendBlocks", [0])[-1] if river.get("trendBlocks") else 0

    bma_ser = bma.get("series", [])
    bma_now = bma_ser[-1] if bma_ser else None
    bma_prev = bma_ser[-2] if len(bma_ser) >= 2 else None

    m_osc = macd_d.get("osc", [None])[-1] if macd_d.get("osc") else None
    m_osc_p = macd_d.get("osc", [None, None])[-2] if len(macd_d.get("osc", [])) >= 2 else None
    r6 = rsi_d.get("rsi1", [None])[-1] if rsi_d.get("rsi1") else None
    tw = tower_items[-1] if tower_items else {}
    bbp = bbp_items[-1] if bbp_items else {}
    rs = rs_items[-1] if rs_items else {}
    rs_conds = set(rs.get("conds", []))

    flags: dict[str, bool] = {
        "st_bull": st_t == 1,
        "st_flip_buy": bool(st.get("buySignals", [False])[-1]),
        "st_bear": st_t == -1,
        "st_flip_sell": bool(st.get("sellSignals", [False])[-1]),
        "kdj_double_break": bool(kdj.get("doubleBreak", [False])[-1]),
        "kdj_above_target": kdj_tl is not None and c_now > float(kdj_tl),
        "kdj_below_target": kdj_tl is not None and c_now < float(kdj_tl),
        "step_up2": chg_pct >= 2.0,
        "step_dn2": chg_pct <= -2.0,
        "us_bull": us_s is not None and us_m is not None and us_l is not None and us_s > us_m > us_l,
        "us_bear": us_s is not None and us_m is not None and us_l is not None and us_s < us_m < us_l,
        "wma_cond_bull": bool(wma_r.get("bullReso", [False])[-1]),
        "wma_dist_bull": wf is not None and c_now > float(wf),
        "wma_cond_bear": bool(wma_r.get("bearReso", [False])[-1]),
        "wma_dist_bear": wf is not None and c_now < float(wf),
        "river_bull": r_s is not None and r_l is not None and r_s > r_l,
        "river_buy_sig": (
            r_s is not None
            and r_l is not None
            and r_s_prev is not None
            and r_l_prev is not None
            and r_s > r_l
            and r_s_prev <= r_l_prev
        ),
        "river_dw_reso": tb in (1, 2) and (r_s is not None and r_l is not None and r_s > r_l),
        "river_dwm_reso": tb == 1 and bool(wma_r.get("bullReso", [False])[-1]),
        "river_bear": r_s is not None and r_l is not None and r_s < r_l,
        "river_sell_sig": (
            r_s is not None
            and r_l is not None
            and r_s_prev is not None
            and r_l_prev is not None
            and r_s < r_l
            and r_s_prev >= r_l_prev
        ),
        "trend_1_strong_bull": tb == 1,
        "trend_2_pullback": tb == 2,
        "trend_6_bear_to_bull": tb == 6,
        "trend_4_strong_bear": tb == 7,
        "trend_3_bull_rev": tb == 3,
        "trend_7_entangle": tb == 4,
        "atr_bull": bool(
            atr_t.get("longStop") and atr_t["longStop"][-1] is not None and c_now > atr_t["longStop"][-1]
        ),
        "atr_bear": bool(
            atr_t.get("shortStop") and atr_t["shortStop"][-1] is not None and c_now < atr_t["shortStop"][-1]
        ),
        "bestma_above": bool(bma.get("aboveBestMa")),
        "bestma_cross_up": (
            bma_now is not None
            and bma_prev is not None
            and c_now > float(bma_now)
            and c_prev <= float(bma_prev)
        ),
        "bestma_plateau_bull": bool(bma.get("isPlateau")) and bma.get("holding") == "long",
        "bestma_below": bma_now is not None and c_now < float(bma_now),
        "bestma_cross_dn": (
            bma_now is not None
            and bma_prev is not None
            and c_now < float(bma_now)
            and c_prev >= float(bma_prev)
        ),
        "ma_bull_align": bool(
            not np.isnan(ma5[-1])
            and not np.isnan(ma10[-1])
            and not np.isnan(ma20[-1])
            and ma5[-1] > ma10[-1] > ma20[-1]
        ),
        "ma_golden_cross": bool(
            not np.isnan(ma5[-1])
            and not np.isnan(ma20[-1])
            and not np.isnan(ma5[-2])
            and not np.isnan(ma20[-2])
            and ma5[-1] > ma20[-1]
            and ma5[-2] <= ma20[-2]
        ),
        "ma_bear_align": bool(
            not np.isnan(ma5[-1])
            and not np.isnan(ma10[-1])
            and not np.isnan(ma20[-1])
            and ma5[-1] < ma10[-1] < ma20[-1]
        ),
        "ma_death_cross": bool(
            not np.isnan(ma5[-1])
            and not np.isnan(ma20[-1])
            and not np.isnan(ma5[-2])
            and not np.isnan(ma20[-2])
            and ma5[-1] < ma20[-1]
            and ma5[-2] >= ma20[-2]
        ),
        "vol_expand": bool(not np.isnan(vma5[-1]) and vma5[-1] > 0 and v[-1] >= vma5[-1] * 1.5),
        "vol_shrink": bool(not np.isnan(vma5[-1]) and vma5[-1] > 0 and v[-1] <= vma5[-1] * 0.6),
        "macd_bull": m_osc is not None and m_osc > 0,
        "macd_golden": m_osc is not None and m_osc_p is not None and m_osc > 0 and m_osc_p <= 0,
        "macd_bear": m_osc is not None and m_osc < 0,
        "macd_death": m_osc is not None and m_osc_p is not None and m_osc < 0 and m_osc_p >= 0,
        "rsi_bull": r6 is not None and r6 > 50.0,
        "rsi_oversold": r6 is not None and r6 < 30.0,
        "rsi_overbought": r6 is not None and r6 > 70.0,
        "tower_red": tw.get("trend") == 1,
        "tower_flip_red": bool(tw.get("flipRed")),
        "tower_best_buy": bool(tw.get("isBestBuy")),
        "tower_green": tw.get("trend") == -1,
        "tower_flip_green": bool(tw.get("flipGreen")),
        "tower_take_profit": bool(tw.get("isBestTakeProfit") or tw.get("isBestClearSell")),
        "bbp_sync_bull": bool(bbp.get("plot11")),
        "bbp_entry_buy": bool(bbp.get("plot20")),
        "bbp_common_buy": bool(bbp.get("plot14")),
        "bbp_exit_sell": bool(bbp.get("plot21")),
        "rsmacd_bull": rs.get("oscType") == 3,
        "rsmacd_super_buy": bool(rs_conds & {1, 16, 32, 60}),
        "rsmacd_bear": rs.get("oscType") == 6,
    }
    return flags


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
    selected_conditions: list[str] | None = None,
    logic: str = "AND",
    exclude_etf: bool = False,
    engine: QuantEngine | None = None,
) -> dict[str, Any]:
    """
    Scan ALL symbols provided (zero artificial 180-symbol truncation).
    Supports AI modes, custom 60-condition AND/OR screening, and TAIEX Alpha backtest summary.
    """
    eng = engine or QuantEngine()
    items: list[dict[str, Any]] = []
    conds_filter = [c for c in (selected_conditions or []) if c]

    # Compute TAIEX benchmark forward return for Alpha comparison when backtesting
    taiex_fwd: dict[str, float | None] | None = None
    if backtest_date and "TAIEX" in bars_by_symbol:
        tb = bars_by_symbol["TAIEX"]
        t_cut = -1
        for i, b in enumerate(tb):
            if str(b["tradeDate"]) <= backtest_date:
                t_cut = i
        if t_cut >= 0:
            taiex_fwd = evaluate_forward_returns(tb, t_cut, direction=1)

    for sym, full_bars in bars_by_symbol.items():
        if exclude_etf and sym.startswith("00"):
            continue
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
        all_ind = eng.compute(eval_bars, adj=adj)
        cond_flags = evaluate_60_conditions(eval_bars, all_ind, adj=adj)
        matched_tags = [k for k, ok in cond_flags.items() if ok]

        sig = res["signal"]
        if mode == "ai_buy" and sig != "buy":
            continue
        if mode == "ai_sell" and sig != "sell":
            continue
        if mode == "custom" and conds_filter:
            if logic.upper() == "OR":
                if not any(cond_flags.get(cid, False) for cid in conds_filter):
                    continue
            else:
                if not all(cond_flags.get(cid, False) for cid in conds_filter):
                    continue

        row: dict[str, Any] = {
            "symbol": sym,
            "market": eval_bars[-1].get("market", "tse"),
            "tradeDate": eval_bars[-1]["tradeDate"],
            "close": eval_bars[-1]["close"],
            "matchedConditions": matched_tags,
            **res,
        }
        if backtest_date:
            direction = -1 if mode == "ai_sell" or sig == "sell" else 1
            row["forward"] = evaluate_forward_returns(full_bars, cutoff_idx, direction=direction)
        items.append(row)

    reverse = mode != "ai_sell"
    items.sort(key=lambda x: float(x["aiScore"]), reverse=reverse)

    bt_summary: dict[str, Any] | None = None
    if backtest_date:
        r5 = [
            float(it["forward"]["dirRet5"])
            for it in items
            if it.get("forward", {}).get("dirRet5") is not None
        ]
        rl = [
            float(it["forward"]["dirRetLatest"])
            for it in items
            if it.get("forward", {}).get("dirRetLatest") is not None
        ]
        avg_r5 = round(sum(r5) / len(r5), 2) if r5 else None
        avg_rl = round(sum(rl) / len(rl), 2) if rl else None
        win_r5 = round(sum(1 for x in r5 if x > 0) / len(r5) * 100.0, 1) if r5 else None
        taiex_5 = taiex_fwd.get("dirRet5") if taiex_fwd else None
        taiex_l = taiex_fwd.get("dirRetLatest") if taiex_fwd else None
        bt_summary = {
            "avgRet5Pct": avg_r5,
            "avgRetLatestPct": avg_rl,
            "winRate5Pct": win_r5,
            "taiexRet5Pct": taiex_5,
            "taiexRetLatestPct": taiex_l,
            "alpha5Pct": round(avg_r5 - taiex_5, 2) if (avg_r5 is not None and taiex_5 is not None) else None,
            "alphaLatestPct": round(avg_rl - taiex_l, 2)
            if (avg_rl is not None and taiex_l is not None)
            else None,
        }

    return {
        "mode": mode,
        "sensitivity": sensitivity,
        "backtestDate": backtest_date,
        "logic": logic,
        "selectedConditions": conds_filter,
        "scannedCount": len(bars_by_symbol),
        "matchedCount": len(items),
        "backtestSummary": bt_summary,
        "items": items,
    }
