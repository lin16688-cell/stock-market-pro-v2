"""Backend Gate 1 MarketGateway: validation, P1-P5 source arbitration, monotonic sequencing, and audit log."""

from __future__ import annotations

import threading
import time
from collections import deque
from typing import Any

from pydantic import ValidationError

from shared_contracts import (
    AuditRejection,
    CanonicalBar,
    CanonicalEnvelope,
    CanonicalQuote,
    ChannelType,
    DataSource,
    MarketType,
    get_tw_limit_state,
    resolve_symbol_market,
)

SOURCE_PRIORITY: dict[DataSource, int] = {
    DataSource.XQ_DDE: 1,
    DataSource.TWSE_MIS: 2,
    DataSource.TAIFEX_OFFICIAL: 2,
    DataSource.CNYES: 2,
    DataSource.YAHOO: 3,
    DataSource.TWSE_OFFICIAL: 4,
    DataSource.TPEX_OFFICIAL: 4,
    DataSource.FINMIND: 4,
    DataSource.MOPS: 4,
    DataSource.STATIC_SNAPSHOT: 5,
}


class MarketGateway:
    """
    Gate 1 ingestion & arbitration authority.
    Validates every incoming quote/bar, arbitrates by (tradeDate DESC, priority ASC, ts DESC),
    assigns strictly monotonic sequence numbers, and maintains an inspection quarantine ring buffer.
    """

    def __init__(self, *, max_rejections: int = 200) -> None:
        self._lock = threading.RLock()
        self._seq = 0
        self._latest_quotes: dict[str, CanonicalEnvelope] = {}
        self._rejections: deque[AuditRejection] = deque(maxlen=max_rejections)
        self._accepted_count = 0

    def _next_seq(self) -> int:
        self._seq += 1
        return self._seq

    def _record_rejection(self, source: str, symbol: str, reason_code: str, detail: str) -> AuditRejection:
        rej = AuditRejection(
            rejectedAt=int(time.time() * 1000),
            gate="backend_gate_1",
            source=source,
            symbol=symbol,
            reasonCode=reason_code,
            detail=detail,
        )
        self._rejections.appendleft(rej)
        return rej

    def ingest_quote(
        self,
        raw_quote: dict[str, Any],
        *,
        source: DataSource,
        exchange_ts: int | None = None,
    ) -> CanonicalEnvelope | None:
        now_ms = int(time.time() * 1000)
        ex_ts = int(exchange_ts or now_ms)
        symbol = str(raw_quote.get("symbol") or "").strip().upper()
        market_str = resolve_symbol_market(
            symbol,
            hint=str(raw_quote.get("market") or ""),
            sector=str(raw_quote.get("sector") or ""),
        )

        # Auto-compute limitState if prevClose is available
        price_val = raw_quote.get("price")
        prev_close = raw_quote.get("prevClose")
        limit_state = raw_quote.get("limitState")
        if (
            limit_state is None
            and isinstance(price_val, (int, float))
            and isinstance(prev_close, (int, float))
        ):
            computed = get_tw_limit_state(float(price_val), float(prev_close), code=symbol, market=market_str)
            limit_state = computed or "none"

        candidate_dict = {
            "symbol": symbol,
            "market": market_str,
            "price": price_val,
            "open": raw_quote.get("open"),
            "high": raw_quote.get("high"),
            "low": raw_quote.get("low"),
            "prevClose": prev_close,
            "volume": raw_quote.get("volume", 0.0),
            "amount": raw_quote.get("amount"),
            "bidPrice": raw_quote.get("bidPrice"),
            "askPrice": raw_quote.get("askPrice"),
            "limitState": limit_state or "none",
            "tradeDate": raw_quote.get("tradeDate"),
        }

        with self._lock:
            try:
                quote = CanonicalQuote.model_validate(candidate_dict)
            except ValidationError as err:
                self._record_rejection(
                    source.value,
                    symbol or "unknown",
                    "QUOTE_SCHEMA_INVALID",
                    str(err.errors()[0]["msg"]),
                )
                return None

            # Domain sanity check: prevent >15% impossible jump on regular TW cash equities
            if quote.market in (MarketType.TSE, MarketType.OTC) and quote.prev_close:
                pct = abs(quote.price - quote.prev_close) / quote.prev_close
                if pct > 0.15:
                    self._record_rejection(
                        source.value,
                        quote.symbol,
                        "QUOTE_SPIKE_REJECTED",
                        f"price={quote.price} deviates {pct:.2%} from prevClose={quote.prev_close}",
                    )
                    return None

            priority = SOURCE_PRIORITY.get(source, 9)
            existing = self._latest_quotes.get(quote.symbol)
            if existing is not None:
                prev_date = str(existing.payload.get("tradeDate") or "")
                new_date = str(quote.trade_date or "")
                # Never overwrite a newer official trade date with an older date
                if prev_date and new_date and new_date < prev_date:
                    self._record_rejection(
                        source.value,
                        quote.symbol,
                        "STALE_TRADE_DATE",
                        f"incoming tradeDate {new_date} < existing {prev_date}",
                    )
                    return None
                # On the same trade date, do not allow lower priority to overwrite fresh higher priority
                if (
                    prev_date == new_date
                    and priority > existing.priority
                    and (now_ms - existing.ingest_ts) < 15_000
                ):
                    return existing

            env = CanonicalEnvelope(
                seq=self._next_seq(),
                channel=ChannelType.QUOTE,
                symbol=quote.symbol,
                market=quote.market,
                source=source,
                priority=priority,
                exchangeTs=ex_ts,
                ingestTs=now_ms,
                payload=quote.model_dump(by_alias=True),
            )
            self._latest_quotes[quote.symbol] = env
            self._accepted_count += 1
            return env

    def validate_bars(
        self,
        raw_bars: list[dict[str, Any]],
        *,
        source: DataSource,
    ) -> list[CanonicalBar]:
        valid: list[CanonicalBar] = []
        with self._lock:
            for item in raw_bars:
                try:
                    bar = CanonicalBar.model_validate(item)
                    valid.append(bar)
                except ValidationError as err:
                    self._record_rejection(
                        source.value,
                        str(item.get("symbol") or "unknown"),
                        "BAR_SCHEMA_INVALID",
                        str(err.errors()[0]["msg"]),
                    )
        valid.sort(key=lambda b: b.ts)
        return valid

    def snapshot_quotes(self) -> dict[str, dict[str, Any]]:
        with self._lock:
            return {sym: env.model_dump(by_alias=True) for sym, env in self._latest_quotes.items()}

    def clear_rejections(self) -> int:
        with self._lock:
            n = len(self._rejections)
            self._rejections.clear()
            return n

    def health_report(self) -> dict[str, Any]:
        with self._lock:
            return {
                "seq": self._seq,
                "trackedSymbols": len(self._latest_quotes),
                "acceptedCount": self._accepted_count,
                "rejectionCount": len(self._rejections),
                "recentRejections": [r.model_dump(by_alias=True) for r in list(self._rejections)[:20]],
            }
