"""Single Source of Truth quantitative indicator, backtest, and screener engine."""

from .engine import QuantEngine, create_default_registry
from .registry import IndicatorCategory, IndicatorPlugin, IndicatorRegistry
from .screener import SCREENER_CONDITIONS, evaluate_60_conditions, evaluate_forward_returns, scan_universe

__all__ = [
    "IndicatorCategory",
    "IndicatorPlugin",
    "IndicatorRegistry",
    "QuantEngine",
    "SCREENER_CONDITIONS",
    "create_default_registry",
    "evaluate_60_conditions",
    "evaluate_forward_returns",
    "scan_universe",
]
