"""Plugin registry contract for extensible technical indicators."""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any, Literal

IndicatorCategory = Literal["overlay", "subchart", "signal"]


class IndicatorPlugin(ABC):
    """Base contract for every indicator plugin so new indicators require zero core edits."""

    id: str
    name: str
    category: IndicatorCategory

    @abstractmethod
    def default_params(self) -> dict[str, Any]:
        """Return default configuration parameters."""

    @abstractmethod
    def compute(self, bars: list[dict[str, Any]], params: dict[str, Any] | None = None) -> dict[str, Any]:
        """Compute indicator series without mutating input bars."""


class IndicatorRegistry:
    """In-memory registry of indicator plugins."""

    def __init__(self) -> None:
        self._plugins: dict[str, IndicatorPlugin] = {}

    def register(self, plugin: IndicatorPlugin) -> None:
        if plugin.id in self._plugins:
            raise ValueError(f"Duplicate indicator plugin id: {plugin.id}")
        self._plugins[plugin.id] = plugin

    def get(self, plugin_id: str) -> IndicatorPlugin:
        if plugin_id not in self._plugins:
            raise KeyError(f"Indicator plugin not found: {plugin_id}")
        return self._plugins[plugin_id]

    def list_ids(self) -> list[str]:
        return sorted(self._plugins.keys())
