"""Pluggable MarketProvider contract & ProviderRegistry."""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any

from shared_contracts import DataSource


class MarketProvider(ABC):
    """Base contract for external market data providers (TWSE, TPEx, Yahoo, FinMind, TAIFEX, cnyes, MOPS)."""

    id: str
    source: DataSource

    @abstractmethod
    async def health_check(self) -> bool:
        """Return True if the upstream provider is reachable."""

    async def fetch_market_snapshot(self) -> list[dict[str, Any]]:
        return []

    async def fetch_daily_bars(self, symbol: str, market: str = "tse") -> list[dict[str, Any]]:
        return []

    async def fetch_live_quotes(self, symbols: list[tuple[str, str]]) -> list[dict[str, Any]]:
        return []


class ProviderRegistry:
    """Registry allowing new market data adapters (e.g., Shioaji, Fugle) to be plugged in cleanly."""

    def __init__(self) -> None:
        self._providers: dict[str, MarketProvider] = {}

    def register(self, provider: MarketProvider) -> None:
        if provider.id in self._providers:
            raise ValueError(f"Duplicate provider id: {provider.id}")
        self._providers[provider.id] = provider

    def get(self, provider_id: str) -> MarketProvider:
        if provider_id not in self._providers:
            raise KeyError(f"Provider not found: {provider_id}")
        return self._providers[provider_id]

    def list_ids(self) -> list[str]:
        return sorted(self._providers.keys())
