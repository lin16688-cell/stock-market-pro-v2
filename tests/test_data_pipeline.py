"""Tests for Gate 1 MarketGateway, ROC/ISO dates, corporate adjustment, and ProviderRegistry."""

from __future__ import annotations

import pytest

from data_pipeline import (
    MarketGateway,
    ProviderRegistry,
    ThrottledHttpClient,
    TpexOfficialProvider,
    TwseOfficialProvider,
    apply_backward_adjustments,
    parse_roc_or_iso_date,
)
from shared_contracts import DataSource


def test_parse_roc_or_iso_date_never_fabricates() -> None:
    assert parse_roc_or_iso_date("1151211") == "2026-12-11"
    assert parse_roc_or_iso_date("115/12/11") == "2026-12-11"
    assert parse_roc_or_iso_date("20261211") == "2026-12-11"
    assert parse_roc_or_iso_date("2026-12-11") == "2026-12-11"
    assert parse_roc_or_iso_date("") is None
    assert parse_roc_or_iso_date(None) is None


def test_twse_and_tpex_parsers_preserve_upstream_date() -> None:
    http = ThrottledHttpClient()
    twse = TwseOfficialProvider(http)
    parsed_tse = twse.parse_stock_day_all(
        [
            {
                "Date": "1151211",
                "Code": "2330",
                "Name": "台積電",
                "OpeningPrice": "1050.0",
                "HighestPrice": "1065.0",
                "LowestPrice": "1045.0",
                "ClosingPrice": "1060.0",
                "Change": "+15.0",
                "TradeVolume": "32500000",
                "TradeValue": "34450000000",
            }
        ]
    )
    assert parsed_tse[0]["tradeDate"] == "2026-12-11"
    assert parsed_tse[0]["prevClose"] == 1045.0
    assert parsed_tse[0]["volume"] == 32500.0

    tpex = TpexOfficialProvider(http)
    parsed_otc = tpex.parse_mainboard_quotes(
        [
            {
                "Date": "1151211",
                "SecuritiesCompanyCode": "6190",
                "CompanyName": "萬泰科",
                "Open": "63.6",
                "High": "64.0",
                "Low": "60.2",
                "Close": "60.2",
                "Change": "-6.6",
                "TradingShares": "4475000",
            }
        ]
    )
    assert parsed_otc[0]["tradeDate"] == "2026-12-11"
    assert parsed_otc[0]["prevClose"] == 66.8


def test_gateway_priority_arbitration_and_spike_rejection() -> None:
    gw = MarketGateway()

    # 1. Valid P1 XQ quote accepted with auto-computed limitState='down'
    env1 = gw.ingest_quote(
        {
            "symbol": "6190",
            "market": "otc",
            "price": 60.2,
            "open": 63.6,
            "high": 64.0,
            "low": 60.2,
            "prevClose": 66.8,
            "volume": 4475,
            "tradeDate": "2026-12-11",
        },
        source=DataSource.XQ_DDE,
    )
    assert env1 is not None
    assert env1.seq == 1
    assert env1.payload["limitState"] == "down"

    # 2. Stale older date rejected
    stale = gw.ingest_quote(
        {"symbol": "6190", "market": "otc", "price": 66.8, "prevClose": 66.0, "tradeDate": "2026-12-10"},
        source=DataSource.TWSE_OFFICIAL,
    )
    assert stale is None

    # 3. Impossible >15% spike rejected
    spike = gw.ingest_quote(
        {"symbol": "6190", "market": "otc", "price": 95.0, "prevClose": 66.8, "tradeDate": "2026-12-11"},
        source=DataSource.YAHOO,
    )
    assert spike is None

    # 4. Lower priority Yahoo on same day within 15s cannot overwrite fresh P1 XQ
    kept = gw.ingest_quote(
        {"symbol": "6190", "market": "otc", "price": 60.5, "prevClose": 66.8, "tradeDate": "2026-12-11"},
        source=DataSource.YAHOO,
    )
    assert kept is not None
    assert kept.source == DataSource.XQ_DDE
    assert kept.payload["price"] == 60.2

    health = gw.health_report()
    assert health["rejectionCount"] == 2
    assert health["acceptedCount"] == 1


def test_backward_corporate_adjustment_cash_dividend() -> None:
    bars = [
        {"tradeDate": "2026-07-15", "open": 100.0, "high": 102.0, "low": 99.0, "close": 100.0},
        {"tradeDate": "2026-07-16", "open": 95.0, "high": 97.0, "low": 94.0, "close": 96.0},
    ]
    events = [{"eventDate": "2026-07-16", "cashDiv": 5.0, "stockDiv": 0.0, "splitRatio": 1.0}]
    adjusted = apply_backward_adjustments(bars, events)
    # Prior day close 100 adjusted by (100-5)/100 = 0.95 -> 95.0
    assert adjusted[0]["adjClose"] == pytest.approx(95.0, rel=1e-6)
    assert adjusted[1]["adjClose"] == pytest.approx(96.0, rel=1e-6)


def test_provider_registry_rejects_duplicates() -> None:
    http = ThrottledHttpClient()
    reg = ProviderRegistry()
    reg.register(TwseOfficialProvider(http))
    reg.register(TpexOfficialProvider(http))
    assert reg.list_ids() == ["tpex_official", "twse_official"]
    with pytest.raises(ValueError):
        reg.register(TwseOfficialProvider(http))
