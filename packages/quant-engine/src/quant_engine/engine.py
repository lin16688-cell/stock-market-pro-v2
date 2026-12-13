"""Unified QuantEngine: auto-registers all 15 indicator plugins and emits structured diagnostics."""

from __future__ import annotations

from typing import Any

from .indicators import (
    AtrTrailPlugin,
    BbpRsiPlugin,
    BestAutoMaPlugin,
    DoubleRiverPlugin,
    KdjSwingPlugin,
    MacdPlugin,
    Mtf3KPlugin,
    RsiPlugin,
    RsMacdPlugin,
    StepLinesPlugin,
    SuperTrendPlugin,
    TowerPlugin,
    UsmaPlugin,
    VolumePlugin,
    WmaResoPlugin,
)
from .registry import IndicatorRegistry


def create_default_registry() -> IndicatorRegistry:
    reg = IndicatorRegistry()
    for plugin in (
        SuperTrendPlugin(),
        KdjSwingPlugin(),
        StepLinesPlugin(),
        UsmaPlugin(),
        WmaResoPlugin(),
        DoubleRiverPlugin(),
        AtrTrailPlugin(),
        Mtf3KPlugin(),
        BestAutoMaPlugin(),
        VolumePlugin(),
        MacdPlugin(),
        RsiPlugin(),
        TowerPlugin(),
        BbpRsiPlugin(),
        RsMacdPlugin(),
    ):
        reg.register(plugin)
    return reg


class QuantEngine:
    """Single Source of Truth indicator & diagnostic engine (zero HTML string concatenation)."""

    def __init__(self, registry: IndicatorRegistry | None = None) -> None:
        self.registry = registry or create_default_registry()

    def compute(
        self,
        bars: list[dict[str, Any]],
        *,
        plugin_ids: list[str] | None = None,
        params_by_id: dict[str, dict[str, Any]] | None = None,
        adj: bool = True,
    ) -> dict[str, Any]:
        target_ids = plugin_ids or self.registry.list_ids()
        overrides = params_by_id or {}
        results: dict[str, Any] = {}
        for pid in target_ids:
            plugin = self.registry.get(pid)
            p = dict(overrides.get(pid, {}))
            if "adj" in plugin.default_params() and "adj" not in p:
                p["adj"] = adj
            results[pid] = plugin.compute(bars, p)
        return results

    def evaluate_ai_score(
        self,
        bars: list[dict[str, Any]],
        *,
        adj: bool = True,
        sensitivity: str = "normal",
    ) -> dict[str, Any]:
        """AI multi-factor scoring with v1 risk-control gates (crash cap, limit-up cool-down, resonance)."""
        if len(bars) < 30:
            return {"aiScore": 0.0, "signal": "neutral", "bullCount": 0, "bearCount": 0, "reasons": []}

        out = self.compute(
            bars,
            plugin_ids=[
                "supertrend",
                "double_river",
                "wma_reso",
                "best_auto_ma",
                "tower",
                "bbp_rsi",
                "rs_macd",
                "mtf_3k",
            ],
            adj=adj,
        )
        bull_reasons: list[str] = []
        bear_reasons: list[str] = []
        score = 0.0

        st_trend = out["supertrend"]["trend"][-1]
        if st_trend == 1:
            score += 18
            bull_reasons.append("SuperTrend 多方趨勢")
        else:
            score -= 18
            bear_reasons.append("SuperTrend 空方趨勢")

        tb = out["double_river"]["trendBlocks"][-1]
        if tb in (1, 2):
            score += 16
            bull_reasons.append(f"雙河流多方區塊({tb})")
        elif tb in (6, 7):
            score -= 16
            bear_reasons.append(f"雙河流空方區塊({tb})")

        if out["wma_reso"]["bullReso"][-1]:
            score += 12
            bull_reasons.append("WMA/EMA 多方共振")
        elif out["wma_reso"]["bearReso"][-1]:
            score -= 12
            bear_reasons.append("WMA/EMA 空方共振")

        best_ma = out["best_auto_ma"]
        if best_ma.get("aboveBestMa"):
            score += 15
            bull_reasons.append(f"站上最佳均線 MA{best_ma.get('bestMa')}")
        elif best_ma.get("bestMa") is not None:
            score -= 15
            bear_reasons.append(f"跌破最佳均線 MA{best_ma.get('bestMa')}")

        tower_last = out["tower"]["items"][-1]
        if tower_last["trend"] == 1:
            score += 12
            bull_reasons.append(f"寶塔線紅柱(狀態{tower_last['stateCode']})")
        else:
            score -= 12
            bear_reasons.append(f"寶塔線綠柱(狀態{tower_last['stateCode']})")

        bbp_last = out["bbp_rsi"]["items"][-1]
        if bbp_last["plot11"]:
            score += 12
            bull_reasons.append("牛熊力道強多")
        elif bbp_last["plot21"]:
            score -= 12
            bear_reasons.append("牛熊力道空方")

        if out["mtf_3k"]["step3Trigger"]:
            score += 15
            bull_reasons.append("3K 多週期回測買點")

        # Risk-control gates aligned with v1 smart_screener.py:2285-2381
        c_now = float(bars[-1]["close"])
        c_prev = float(bars[-2]["close"])
        chg_pct = ((c_now - c_prev) / c_prev * 100.0) if c_prev > 0 else 0.0
        if chg_pct <= -8.5:
            score = min(score, -35.0)
            bear_reasons.append("單日暴跌風險截斷")
        elif chg_pct <= -4.5:
            score = min(score, -12.0)
        elif chg_pct >= 9.5 and score > 50.0:
            score *= 0.85  # limit-up chase cool-down

        thresholds = {"strict": (50.0, -50.0), "normal": (38.0, -38.0), "loose": (24.0, -24.0)}
        hi_th, lo_th = thresholds.get(sensitivity, (38.0, -38.0))
        if score >= hi_th and len(bull_reasons) >= 3 and (len(bull_reasons) - len(bear_reasons)) >= 2:
            signal = "buy"
        elif score <= lo_th and len(bear_reasons) >= 3 and (len(bear_reasons) - len(bull_reasons)) >= 2:
            signal = "sell"
        else:
            signal = "neutral"

        return {
            "aiScore": round(score, 2),
            "signal": signal,
            "changePct": round(chg_pct, 2),
            "bullCount": len(bull_reasons),
            "bearCount": len(bear_reasons),
            "bullReasons": bull_reasons,
            "bearReasons": bear_reasons,
            "bestAutoMa": {k: v for k, v in best_ma.items() if k != "series"},
            "towerState": tower_last["stateCode"],
            "rsMacdConds": out["rs_macd"]["items"][-1]["conds"],
        }
