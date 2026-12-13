"""Single Source of Truth quantitative indicator, backtest, and screener engine."""

from .engine import QuantEngine, create_default_registry
from .registry import IndicatorCategory, IndicatorPlugin, IndicatorRegistry
from .screener import evaluate_forward_returns, scan_universe

__all__ = [
    "IndicatorCategory",
    "IndicatorPlugin",
    "IndicatorRegistry",
    "QuantEngine",
    "create_default_registry",
    "evaluate_forward_returns",
    "scan_universe",
]
