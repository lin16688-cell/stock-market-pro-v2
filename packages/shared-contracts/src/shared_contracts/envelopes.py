"""Canonical market data models shared between Gate 1 (Backend) and Gate 2 (Frontend)."""

from __future__ import annotations

import math
from enum import StrEnum
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class MarketType(StrEnum):
    TSE = "tse"
    OTC = "otc"
    IDX = "idx"
    FUT = "fut"
    GLOBAL = "global"


class DataSource(StrEnum):
    XQ_DDE = "xq_dde"
    TWSE_MIS = "twse_mis"
    TWSE_OFFICIAL = "twse_official"
    TPEX_OFFICIAL = "tpex_official"
    TAIFEX_OFFICIAL = "taifex_official"
    CNYES = "cnyes"
    YAHOO = "yahoo"
    FINMIND = "finmind"
    MOPS = "mops"
    STATIC_SNAPSHOT = "static_snapshot"


class ChannelType(StrEnum):
    QUOTE = "quote"
    TICK = "tick"
    BAR = "bar"
    MARKET_STATUS = "market_status"
    SETTINGS_SYNC = "settings_sync"


LimitState = Literal["up", "down", "none"]


def _check_finite(v: float | None, field_name: str) -> float | None:
    if v is not None and not math.isfinite(v):
        raise ValueError(f"{field_name} must be finite")
    return v


class CanonicalQuote(BaseModel):
    model_config = ConfigDict(extra="forbid")

    symbol: str = Field(min_length=1, max_length=32)
    market: MarketType
    price: float = Field(gt=0)
    open: float | None = Field(default=None, gt=0)
    high: float | None = Field(default=None, gt=0)
    low: float | None = Field(default=None, gt=0)
    prev_close: float | None = Field(default=None, gt=0, alias="prevClose")
    volume: float = Field(default=0.0, ge=0)
    amount: float | None = Field(default=None, ge=0)
    bid_price: float | None = Field(default=None, gt=0, alias="bidPrice")
    ask_price: float | None = Field(default=None, gt=0, alias="askPrice")
    limit_state: LimitState = Field(default="none", alias="limitState")
    trade_date: str | None = Field(default=None, alias="tradeDate")

    @field_validator(
        "price",
        "open",
        "high",
        "low",
        "prev_close",
        "volume",
        "amount",
        "bid_price",
        "ask_price",
    )
    @classmethod
    def validate_finite(cls, v: float | None, info: Any) -> float | None:
        return _check_finite(v, info.field_name)

    @model_validator(mode="after")
    def validate_hl_bounds(self) -> CanonicalQuote:
        if self.high is not None and self.low is not None and self.high < self.low:
            raise ValueError("high must be >= low")
        return self


class CanonicalBar(BaseModel):
    model_config = ConfigDict(extra="forbid")

    symbol: str = Field(min_length=1, max_length=32)
    market: MarketType
    timeframe: str = Field(min_length=1, max_length=8)
    ts: int = Field(gt=0, description="Epoch milliseconds")
    trade_date: str = Field(min_length=8, max_length=16, alias="tradeDate")
    open: float = Field(gt=0)
    high: float = Field(gt=0)
    low: float = Field(gt=0)
    close: float = Field(gt=0)
    volume: float = Field(default=0.0, ge=0)
    amount: float | None = Field(default=None, ge=0)
    adj_open: float | None = Field(default=None, gt=0, alias="adjOpen")
    adj_high: float | None = Field(default=None, gt=0, alias="adjHigh")
    adj_low: float | None = Field(default=None, gt=0, alias="adjLow")
    adj_close: float | None = Field(default=None, gt=0, alias="adjClose")

    @field_validator(
        "open",
        "high",
        "low",
        "close",
        "volume",
        "amount",
        "adj_open",
        "adj_high",
        "adj_low",
        "adj_close",
    )
    @classmethod
    def validate_finite(cls, v: float | None, info: Any) -> float | None:
        return _check_finite(v, info.field_name)

    @model_validator(mode="after")
    def validate_ohlc_geometry(self) -> CanonicalBar:
        if self.high < max(self.open, self.close):
            raise ValueError("high must be >= max(open, close)")
        if self.low > min(self.open, self.close):
            raise ValueError("low must be <= min(open, close)")
        if self.high < self.low:
            raise ValueError("high must be >= low")
        return self


class CanonicalTick(BaseModel):
    model_config = ConfigDict(extra="forbid")

    symbol: str = Field(min_length=1, max_length=32)
    market: MarketType
    ts: int = Field(gt=0)
    price: float = Field(gt=0)
    size: float = Field(ge=0)
    total_volume: float = Field(ge=0, alias="totalVolume")
    side: Literal["buy", "sell", "neutral"] = "neutral"


class CanonicalEnvelope(BaseModel):
    """Unified single-channel envelope transported over WS/SSE and verified by Gate 2."""

    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    seq: int = Field(ge=0)
    channel: ChannelType
    symbol: str = Field(min_length=1, max_length=32)
    market: MarketType
    source: DataSource
    priority: int = Field(ge=1, le=9)
    exchange_ts: int = Field(gt=0, alias="exchangeTs")
    ingest_ts: int = Field(gt=0, alias="ingestTs")
    payload: dict[str, Any]


class AuditRejection(BaseModel):
    """Structured record stored in Quarantine when Gate 1 or Gate 2 rejects a packet."""

    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    rejected_at: int = Field(gt=0, alias="rejectedAt")
    gate: Literal["backend_gate_1", "frontend_gate_2"]
    source: str
    symbol: str
    reason_code: str = Field(alias="reasonCode")
    detail: str
