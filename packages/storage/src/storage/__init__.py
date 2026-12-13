"""Unified local storage layer: SQLite WAL (user state) + DuckDB/Parquet (market warehouse)."""

from .sqlite_store import AppStateStore
from .warehouse import MarketWarehouse

__all__ = ["AppStateStore", "MarketWarehouse"]
__version__ = "2.0.0-alpha.0"
