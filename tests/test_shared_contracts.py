"""Unit tests for shared-contracts (market rules, canonical envelopes, indicator registry)."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from quant_engine.registry import IndicatorPlugin, IndicatorRegistry
from shared_contracts import (
    CanonicalBar,
    CanonicalEnvelope,
    CanonicalQuote,
    ChannelType,
    DataSource,
    MarketType,
    calc_tw_limit_prices,
    get_tw_limit_state,
    get_tw_tick_size,
    resolve_symbol_market,
)


def test_resolve_symbol_market() -> None:
    assert resolve_symbol_market("2330") == "tse"
    assert resolve_symbol_market("6190", sector="上櫃 · 電子零組件") == "otc"
    assert resolve_symbol_market("TAIEX") == "idx"
    assert resolve_symbol_market("FITXN*1") == "fut"
    assert resolve_symbol_market("NVDA") == "global"


def test_tw_tick_and_limit_prices_exact_decimal() -> None:
    assert get_tw_tick_size(9.5) == 0.01
    assert get_tw_tick_size(66.8) == 0.1
    assert get_tw_tick_size(1050) == 5.0
    assert get_tw_tick_size(180, is_etf=True) == 0.05

    limits = calc_tw_limit_prices(66.8, is_etf=False)
    assert limits.limit_down == 60.2
    assert limits.limit_up == 73.4
    assert get_tw_limit_state(60.2, 66.8, code="6190", market="otc") == "down"
    assert get_tw_limit_state(73.4, 66.8, code="6190", market="otc") == "up"
    assert get_tw_limit_state(36814, 38880, code="TAIEX", market="idx") is None


def test_canonical_models_enforce_strict_geometry_and_finite() -> None:
    q = CanonicalQuote(
        symbol="6190",
        market=MarketType.OTC,
        price=60.2,
        open=63.6,
        high=64.0,
        low=60.2,
        prevClose=66.8,
        volume=4475,
        limitState="down",
    )
    assert q.price == 60.2

    with pytest.raises(ValidationError):
        CanonicalQuote(symbol="6190", market=MarketType.OTC, price=float("nan"))

    with pytest.raises(ValidationError):
        CanonicalBar(
            symbol="2330",
            market=MarketType.TSE,
            timeframe="1D",
            ts=1797053400000,
            tradeDate="2026-12-11",
            open=1000,
            high=990,
            low=980,
            close=1010,
            volume=100,
        )

    env = CanonicalEnvelope(
        seq=1,
        channel=ChannelType.QUOTE,
        symbol="6190",
        market=MarketType.OTC,
        source=DataSource.XQ_DDE,
        priority=1,
        exchangeTs=1797053400000,
        ingestTs=1797053400100,
        payload=q.model_dump(by_alias=True),
    )
    assert env.seq == 1


def test_indicator_registry_prevents_duplicates() -> None:
    class _DummyIndicator(IndicatorPlugin):
        id = "sma_check"
        name = "SMA Check"
        category = "overlay"

        def default_params(self) -> dict[str, int]:
            return {"period": 20}

        def compute(self, bars: list[dict], params: dict | None = None) -> dict:
            return {"count": len(bars)}

    reg = IndicatorRegistry()
    reg.register(_DummyIndicator())
    assert reg.list_ids() == ["sma_check"]
    with pytest.raises(ValueError):
        reg.register(_DummyIndicator())
