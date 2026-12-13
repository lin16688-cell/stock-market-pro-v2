"""Multi-source market data ingestion providers and Gate 1 MarketGateway."""

from .corporate_adjust import apply_backward_adjustments
from .gateway import SOURCE_PRIORITY, MarketGateway
from .http_client import HostRateLimiter, ThrottledHttpClient
from .providers import (
    CnyesProvider,
    FinMindProvider,
    MarketProvider,
    MopsProvider,
    ProviderRegistry,
    TaifexProvider,
    TpexOfficialProvider,
    TwseOfficialProvider,
    YahooProvider,
    parse_number,
    parse_roc_or_iso_date,
    to_yahoo_symbol,
)

__all__ = [
    "CnyesProvider",
    "FinMindProvider",
    "HostRateLimiter",
    "MarketGateway",
    "MarketProvider",
    "MopsProvider",
    "ProviderRegistry",
    "SOURCE_PRIORITY",
    "TaifexProvider",
    "ThrottledHttpClient",
    "TpexOfficialProvider",
    "TwseOfficialProvider",
    "YahooProvider",
    "apply_backward_adjustments",
    "parse_number",
    "parse_roc_or_iso_date",
    "to_yahoo_symbol",
]
__version__ = "2.0.0-alpha.0"
