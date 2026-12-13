"""Single Source of Truth for Taiwan stock market rules (classification, tick size, limits, sessions)."""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime, time, timedelta, timezone, tzinfo
from decimal import ROUND_CEILING, ROUND_FLOOR, Decimal
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


def _load_tw_tz() -> tzinfo:
    try:
        return ZoneInfo("Asia/Taipei")
    except ZoneInfoNotFoundError:
        return timezone(timedelta(hours=8))


TW_TZ: tzinfo = _load_tw_tz()

MarketLiteral = Literal["tse", "otc", "idx", "fut", "global"]
LimitLiteral = Literal["up", "down"]

_INDEX_CODES = frozenset({"TAIEX", "TPEX", "^TWII", "^TWOII"})
_ETF_RE = re.compile(r"^00\d")
_GLOBAL_SYMBOL_PREFIXES = ("^",)
_GLOBAL_SYMBOL_SUBSTRINGS = ("=", "-USD")


@dataclass(frozen=True, slots=True)
class LimitPrices:
    limit_up: float
    limit_down: float
    tick_up: float
    tick_down: float


def is_etf_symbol(code: str) -> bool:
    return bool(_ETF_RE.match((code or "").strip().upper()))


def resolve_symbol_market(
    code: str,
    hint: str = "",
    sector: str = "",
    known_global_codes: frozenset[str] = frozenset(),
) -> MarketLiteral:
    """Resolve canonical market type deterministically across backend and frontend."""
    c_u = (code or "").strip().upper()
    m_l = (hint or "").strip().lower()
    sec = (sector or "").strip()

    if m_l in ("idx", "fut", "global", "tse", "otc"):
        return m_l  # type: ignore[return-value]

    if c_u in _INDEX_CODES or "指數" in sec:
        return "idx"
    if "*" in c_u or c_u.startswith(("FITX", "FIMTX", "FITE", "FITF")) or "期貨" in sec:
        return "fut"
    if (
        c_u in known_global_codes
        or "國際" in sec
        or c_u.startswith(_GLOBAL_SYMBOL_PREFIXES)
        or any(sub in c_u for sub in _GLOBAL_SYMBOL_SUBSTRINGS)
        or (c_u.isalpha() and len(c_u) <= 5 and c_u not in _INDEX_CODES)
    ):
        return "global"
    if "上櫃" in sec or "TPEX" in sec.upper() or "OTC" in sec.upper():
        return "otc"
    return "tse"


def get_tw_tick_size(price: float, *, is_etf: bool = False) -> float:
    """Official TWSE/TPEx tick size schedule."""
    if not (price > 0):
        return 0.01
    if is_etf:
        return 0.01 if price < 50 else 0.05
    if price < 10:
        return 0.01
    if price < 50:
        return 0.05
    if price < 100:
        return 0.1
    if price < 500:
        return 0.5
    if price < 1000:
        return 1.0
    return 5.0


def calc_tw_limit_prices(prev_close: float, *, is_etf: bool = False) -> LimitPrices:
    """Compute exact Taiwan +-10% daily limit prices using Decimal to eliminate float drift."""
    pc = Decimal(str(prev_close))
    raw_up = pc * Decimal("1.10")
    raw_dn = pc * Decimal("0.90")

    tick_up = Decimal(str(get_tw_tick_size(float(raw_up), is_etf=is_etf)))
    tick_dn = Decimal(str(get_tw_tick_size(float(raw_dn), is_etf=is_etf)))

    limit_up = (raw_up / tick_up).to_integral_value(rounding=ROUND_FLOOR) * tick_up
    limit_dn = (raw_dn / tick_dn).to_integral_value(rounding=ROUND_CEILING) * tick_dn

    return LimitPrices(
        limit_up=float(limit_up),
        limit_down=float(limit_dn),
        tick_up=float(tick_up),
        tick_down=float(tick_dn),
    )


def get_tw_limit_state(
    price: float,
    prev_close: float,
    *,
    code: str = "",
    market: str = "",
    sector: str = "",
) -> LimitLiteral | None:
    """Determine if a Taiwan cash-market security is at limit-up or limit-down."""
    if not (price > 0 and prev_close > 0):
        return None
    resolved = resolve_symbol_market(code, hint=market, sector=sector)
    if resolved in ("idx", "fut", "global"):
        return None

    etf = is_etf_symbol(code)
    pct = (price - prev_close) / prev_close
    if abs(pct) < 0.09:
        return None

    limits = calc_tw_limit_prices(prev_close, is_etf=etf)
    if pct >= 0.09:
        tol = max(1e-4, limits.tick_up * 0.25)
        if abs(price - limits.limit_up) <= tol or (
            not etf and pct >= 0.0985 and price >= limits.limit_up - limits.tick_up * 0.5
        ):
            return "up"
    elif pct <= -0.09:
        tol = max(1e-4, limits.tick_down * 0.25)
        if abs(price - limits.limit_down) <= tol or (
            not etf and pct <= -0.0985 and price <= limits.limit_down + limits.tick_down * 0.5
        ):
            return "down"
    return None


def is_tw_cash_market_open(now: datetime | None = None) -> bool:
    """Check if Taiwan cash equity market regular session (09:00-13:30 Mon-Fri) is open."""
    dt = (now or datetime.now(TW_TZ)).astimezone(TW_TZ)
    if dt.weekday() >= 5:
        return False
    t = dt.time()
    return time(9, 0) <= t <= time(13, 30)


def is_tw_futures_market_open(now: datetime | None = None) -> bool:
    """Check if TAIFEX day (08:45-13:45) or after-hours (15:00-05:00) session is open."""
    dt = (now or datetime.now(TW_TZ)).astimezone(TW_TZ)
    wd = dt.weekday()
    t = dt.time()
    if wd < 5 and time(8, 45) <= t <= time(13, 45):
        return True
    if wd < 5 and t >= time(15, 0):
        return True
    if wd in (1, 2, 3, 4, 5) and t <= time(5, 0):
        return True
    return False
