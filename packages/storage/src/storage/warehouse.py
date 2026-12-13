"""DuckDB + Parquet OLAP warehouse for full-market Taiwan stock bars, chips, events, and fundamentals."""

from __future__ import annotations

import threading
from pathlib import Path
from typing import Any

import duckdb


class MarketWarehouse:
    """Columnar Parquet + embedded DuckDB warehouse supporting 2,400+ Taiwan symbols."""

    def __init__(self, warehouse_dir: Path | str) -> None:
        self.root = Path(warehouse_dir)
        self.root.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self.db_path = self.root / "warehouse.duckdb"
        self._conn = duckdb.connect(str(self.db_path))
        self._init_tables()

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    def _init_tables(self) -> None:
        with self._lock:
            self._conn.execute(
                """
                CREATE TABLE IF NOT EXISTS bars_daily (
                    symbol VARCHAR NOT NULL,
                    market VARCHAR NOT NULL,
                    trade_date VARCHAR NOT NULL,
                    ts BIGINT NOT NULL,
                    open DOUBLE NOT NULL,
                    high DOUBLE NOT NULL,
                    low DOUBLE NOT NULL,
                    close DOUBLE NOT NULL,
                    volume DOUBLE NOT NULL,
                    amount DOUBLE,
                    adj_open DOUBLE,
                    adj_high DOUBLE,
                    adj_low DOUBLE,
                    adj_close DOUBLE,
                    source VARCHAR NOT NULL,
                    PRIMARY KEY (symbol, trade_date)
                );

                CREATE TABLE IF NOT EXISTS bars_intraday (
                    symbol VARCHAR NOT NULL,
                    market VARCHAR NOT NULL,
                    interval_min INTEGER NOT NULL,
                    ts BIGINT NOT NULL,
                    trade_date VARCHAR NOT NULL,
                    open DOUBLE NOT NULL,
                    high DOUBLE NOT NULL,
                    low DOUBLE NOT NULL,
                    close DOUBLE NOT NULL,
                    volume DOUBLE NOT NULL,
                    source VARCHAR NOT NULL,
                    PRIMARY KEY (symbol, interval_min, ts)
                );

                CREATE TABLE IF NOT EXISTS corporate_events (
                    symbol VARCHAR NOT NULL,
                    event_date VARCHAR NOT NULL,
                    event_type VARCHAR NOT NULL,
                    cash_div DOUBLE DEFAULT 0.0,
                    stock_div DOUBLE DEFAULT 0.0,
                    split_ratio DOUBLE DEFAULT 1.0,
                    PRIMARY KEY (symbol, event_date, event_type)
                );

                CREATE TABLE IF NOT EXISTS chips_daily (
                    symbol VARCHAR NOT NULL,
                    market VARCHAR NOT NULL,
                    trade_date VARCHAR NOT NULL,
                    foreign_net DOUBLE DEFAULT 0.0,
                    trust_net DOUBLE DEFAULT 0.0,
                    dealer_net DOUBLE DEFAULT 0.0,
                    margin_bal DOUBLE DEFAULT 0.0,
                    margin_chg DOUBLE DEFAULT 0.0,
                    short_bal DOUBLE DEFAULT 0.0,
                    short_chg DOUBLE DEFAULT 0.0,
                    margin_limit DOUBLE DEFAULT 0.0,
                    PRIMARY KEY (symbol, trade_date)
                );

                CREATE TABLE IF NOT EXISTS fundamentals_quarterly (
                    symbol VARCHAR NOT NULL,
                    quarter VARCHAR NOT NULL,
                    gross_margin DOUBLE,
                    op_margin DOUBLE,
                    net_margin DOUBLE,
                    pe DOUBLE,
                    pb DOUBLE,
                    yield_rate DOUBLE,
                    PRIMARY KEY (symbol, quarter)
                );

                CREATE TABLE IF NOT EXISTS symbol_directory (
                    symbol VARCHAR PRIMARY KEY,
                    name VARCHAR NOT NULL,
                    market VARCHAR NOT NULL,
                    sector VARCHAR DEFAULT '',
                    en_name VARCHAR DEFAULT '',
                    updated_at BIGINT DEFAULT 0
                );
                """
            )

    def upsert_daily_bars(self, rows: list[dict[str, Any]], *, source: str = "twse_official") -> int:
        if not rows:
            return 0
        payload = [
            (
                str(r["symbol"]).upper(),
                str(r["market"]).lower(),
                str(r["tradeDate"]).replace("/", "-"),
                int(r["ts"]),
                float(r["open"]),
                float(r["high"]),
                float(r["low"]),
                float(r["close"]),
                float(r.get("volume") or 0.0),
                float(r["amount"]) if r.get("amount") is not None else None,
                float(r["adjOpen"]) if r.get("adjOpen") is not None else None,
                float(r["adjHigh"]) if r.get("adjHigh") is not None else None,
                float(r["adjLow"]) if r.get("adjLow") is not None else None,
                float(r["adjClose"]) if r.get("adjClose") is not None else None,
                str(r.get("source") or source),
            )
            for r in rows
        ]
        with self._lock:
            self._conn.executemany(
                """
                INSERT OR REPLACE INTO bars_daily (
                    symbol, market, trade_date, ts, open, high, low, close, volume, amount,
                    adj_open, adj_high, adj_low, adj_close, source
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                payload,
            )
        return len(payload)

    def get_daily_bars(self, symbol: str, *, limit: int | None = None) -> list[dict[str, Any]]:
        sym = symbol.strip().upper()
        with self._lock:
            if limit and limit > 0:
                rows = self._conn.execute(
                    """
                    SELECT symbol, market, trade_date, ts, open, high, low, close, volume, amount,
                           adj_open, adj_high, adj_low, adj_close, source
                    FROM (
                        SELECT * FROM bars_daily WHERE symbol = ? ORDER BY trade_date DESC LIMIT ?
                    ) sub
                    ORDER BY trade_date ASC
                    """,
                    [sym, limit],
                ).fetchall()
            else:
                rows = self._conn.execute(
                    """
                    SELECT symbol, market, trade_date, ts, open, high, low, close, volume, amount,
                           adj_open, adj_high, adj_low, adj_close, source
                    FROM bars_daily WHERE symbol = ? ORDER BY trade_date ASC
                    """,
                    [sym],
                ).fetchall()
        return [
            {
                "symbol": r[0],
                "market": r[1],
                "timeframe": "1D",
                "tradeDate": r[2],
                "ts": int(r[3]),
                "open": float(r[4]),
                "high": float(r[5]),
                "low": float(r[6]),
                "close": float(r[7]),
                "volume": float(r[8]),
                "amount": float(r[9]) if r[9] is not None else None,
                "adjOpen": float(r[10]) if r[10] is not None else None,
                "adjHigh": float(r[11]) if r[11] is not None else None,
                "adjLow": float(r[12]) if r[12] is not None else None,
                "adjClose": float(r[13]) if r[13] is not None else None,
                "source": r[14],
            }
            for r in rows
        ]

    def upsert_intraday_bars(
        self, rows: list[dict[str, Any]], *, interval_min: int, source: str = "yahoo"
    ) -> int:
        if not rows:
            return 0
        payload = [
            (
                str(r["symbol"]).upper(),
                str(r["market"]).lower(),
                int(interval_min),
                int(r["ts"]),
                str(r["tradeDate"]).replace("/", "-"),
                float(r["open"]),
                float(r["high"]),
                float(r["low"]),
                float(r["close"]),
                float(r.get("volume") or 0.0),
                str(r.get("source") or source),
            )
            for r in rows
        ]
        with self._lock:
            self._conn.executemany(
                """
                INSERT OR REPLACE INTO bars_intraday (
                    symbol, market, interval_min, ts, trade_date, open, high, low, close, volume, source
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                payload,
            )
        return len(payload)

    def get_intraday_bars(
        self, symbol: str, *, interval_min: int = 5, limit: int = 1000
    ) -> list[dict[str, Any]]:
        sym = symbol.strip().upper()
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT symbol, market, ts, trade_date, open, high, low, close, volume, source
                FROM (
                    SELECT * FROM bars_intraday
                    WHERE symbol = ? AND interval_min = ?
                    ORDER BY ts DESC LIMIT ?
                ) sub
                ORDER BY ts ASC
                """,
                [sym, interval_min, limit],
            ).fetchall()
        return [
            {
                "symbol": r[0],
                "market": r[1],
                "timeframe": f"{interval_min}m",
                "ts": int(r[2]),
                "tradeDate": r[3],
                "open": float(r[4]),
                "high": float(r[5]),
                "low": float(r[6]),
                "close": float(r[7]),
                "volume": float(r[8]),
                "source": r[9],
            }
            for r in rows
        ]

    def upsert_chips(self, rows: list[dict[str, Any]]) -> int:
        if not rows:
            return 0
        payload = [
            (
                str(r["symbol"]).upper(),
                str(r["market"]).lower(),
                str(r["tradeDate"]).replace("/", "-"),
                float(r.get("foreignNet") or 0.0),
                float(r.get("trustNet") or 0.0),
                float(r.get("dealerNet") or 0.0),
                float(r.get("marginBal") or 0.0),
                float(r.get("marginChg") or 0.0),
                float(r.get("shortBal") or 0.0),
                float(r.get("shortChg") or 0.0),
                float(r.get("marginLimit") or 0.0),
            )
            for r in rows
        ]
        with self._lock:
            self._conn.executemany(
                """
                INSERT OR REPLACE INTO chips_daily (
                    symbol, market, trade_date, foreign_net, trust_net, dealer_net,
                    margin_bal, margin_chg, short_bal, short_chg, margin_limit
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                payload,
            )
        return len(payload)

    def get_chips(self, symbol: str, *, limit: int = 40) -> list[dict[str, Any]]:
        sym = symbol.strip().upper()
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT trade_date, foreign_net, trust_net, dealer_net,
                       margin_bal, margin_chg, short_bal, short_chg, margin_limit
                FROM (
                    SELECT * FROM chips_daily WHERE symbol = ? ORDER BY trade_date DESC LIMIT ?
                ) sub
                ORDER BY trade_date ASC
                """,
                [sym, limit],
            ).fetchall()
        return [
            {
                "tradeDate": r[0],
                "foreignNet": float(r[1]),
                "trustNet": float(r[2]),
                "dealerNet": float(r[3]),
                "marginBal": float(r[4]),
                "marginChg": float(r[5]),
                "shortBal": float(r[6]),
                "shortChg": float(r[7]),
                "marginLimit": float(r[8]),
            }
            for r in rows
        ]

    def upsert_fundamentals(self, rows: list[dict[str, Any]]) -> int:
        if not rows:
            return 0
        payload = [
            (
                str(r["symbol"]).upper(),
                str(r["quarter"]),
                float(r["grossMargin"]) if r.get("grossMargin") is not None else None,
                float(r["opMargin"]) if r.get("opMargin") is not None else None,
                float(r["netMargin"]) if r.get("netMargin") is not None else None,
                float(r["pe"]) if r.get("pe") is not None else None,
                float(r["pb"]) if r.get("pb") is not None else None,
                float(r["yieldRate"]) if r.get("yieldRate") is not None else None,
            )
            for r in rows
        ]
        with self._lock:
            self._conn.executemany(
                """
                INSERT OR REPLACE INTO fundamentals_quarterly (
                    symbol, quarter, gross_margin, op_margin, net_margin, pe, pb, yield_rate
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                payload,
            )
        return len(payload)

    def get_fundamentals(self, symbol: str, *, limit: int = 8) -> list[dict[str, Any]]:
        sym = symbol.strip().upper()
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT quarter, gross_margin, op_margin, net_margin, pe, pb, yield_rate
                FROM (
                    SELECT * FROM fundamentals_quarterly WHERE symbol = ? ORDER BY quarter DESC LIMIT ?
                ) sub
                ORDER BY quarter ASC
                """,
                [sym, limit],
            ).fetchall()
        return [
            {
                "quarter": r[0],
                "grossMargin": r[1],
                "opMargin": r[2],
                "netMargin": r[3],
                "pe": r[4],
                "pb": r[5],
                "yieldRate": r[6],
            }
            for r in rows
        ]

    def upsert_symbols(self, symbols: list[dict[str, Any]], *, updated_at: int = 0) -> int:
        if not symbols:
            return 0
        payload = [
            (
                str(s.get("code") or s.get("symbol") or "").strip().upper(),
                str(s.get("name") or ""),
                str(s.get("market") or "tse").lower(),
                str(s.get("sector") or ""),
                str(s.get("enName") or s.get("en_name") or ""),
                int(updated_at),
            )
            for s in symbols
            if (s.get("code") or s.get("symbol"))
        ]
        with self._lock:
            self._conn.executemany(
                """
                INSERT OR REPLACE INTO symbol_directory (
                    symbol, name, market, sector, en_name, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?)
                """,
                payload,
            )
        return len(payload)

    def search_symbols(self, query: str = "", *, limit: int = 50) -> list[dict[str, Any]]:
        q = query.strip().upper()
        with self._lock:
            if not q:
                rows = self._conn.execute(
                    "SELECT symbol, name, market, sector, en_name "
                    "FROM symbol_directory ORDER BY symbol LIMIT ?",
                    [limit],
                ).fetchall()
            else:
                like = f"%{q}%"
                rows = self._conn.execute(
                    """
                    SELECT symbol, name, market, sector, en_name
                    FROM symbol_directory
                    WHERE UPPER(symbol) LIKE ? OR UPPER(name) LIKE ?
                    ORDER BY CASE WHEN UPPER(symbol) = ? THEN 0
                                  WHEN UPPER(symbol) LIKE ? THEN 1
                                  ELSE 2 END, symbol
                    LIMIT ?
                    """,
                    [like, like, q, f"{q}%", limit],
                ).fetchall()
        return [
            {
                "symbol": r[0],
                "name": r[1],
                "market": r[2],
                "sector": r[3],
                "enName": r[4],
            }
            for r in rows
        ]

    def export_daily_parquet(self, out_path: Path | str | None = None) -> Path:
        """Atomically snapshot bars_daily to columnar Parquet via DuckDB native COPY."""
        target = Path(out_path) if out_path else (self.root / "bars_daily.parquet")
        tmp = target.with_suffix(".parquet.tmp")
        escaped = str(tmp).replace("'", "''")
        with self._lock:
            self._conn.execute(
                f"COPY (SELECT * FROM bars_daily ORDER BY symbol, trade_date) "
                f"TO '{escaped}' (FORMAT PARQUET, COMPRESSION ZSTD)"
            )
        tmp.replace(target)
        return target

    def list_available_symbols(self, *, market: str | None = None) -> list[str]:
        with self._lock:
            if market:
                rows = self._conn.execute(
                    "SELECT DISTINCT symbol FROM bars_daily WHERE market = ? ORDER BY symbol",
                    [market.lower()],
                ).fetchall()
            else:
                rows = self._conn.execute("SELECT DISTINCT symbol FROM bars_daily ORDER BY symbol").fetchall()
        return [str(r[0]) for r in rows]

    def stats(self) -> dict[str, int]:
        with self._lock:
            r1 = self._conn.execute("SELECT COUNT(*) FROM bars_daily").fetchone()
            r2 = self._conn.execute("SELECT COUNT(DISTINCT symbol) FROM bars_daily").fetchone()
            r3 = self._conn.execute("SELECT COUNT(*) FROM symbol_directory").fetchone()
        return {
            "dailyBars": int(r1[0]) if r1 else 0,
            "symbolsWithBars": int(r2[0]) if r2 else 0,
            "directorySymbols": int(r3[0]) if r3 else 0,
        }
