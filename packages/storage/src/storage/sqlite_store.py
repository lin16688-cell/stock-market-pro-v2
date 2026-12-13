"""SQLite WAL repository for user settings, watchlist, drawings, query history, and backtests."""

from __future__ import annotations

import json
import sqlite3
import time
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

SettingScope = str  # "global" | "desktop_layout" | "mobile_layout"


class AppStateStore:
    """ACID SQLite WAL store replacing v1's non-atomic JSON files and localStorage monkey-patching."""

    def __init__(self, db_path: Path | str) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(str(self.db_path), timeout=15.0, isolation_level=None)
        conn.row_factory = sqlite3.Row
        try:
            conn.execute("PRAGMA journal_mode=WAL;")
            conn.execute("PRAGMA synchronous=NORMAL;")
            conn.execute("PRAGMA busy_timeout=10000;")
            conn.execute("PRAGMA foreign_keys=ON;")
            yield conn
        finally:
            conn.close()

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS user_settings (
                    scope TEXT NOT NULL,
                    key TEXT NOT NULL,
                    value_json TEXT NOT NULL,
                    updated_at INTEGER NOT NULL,
                    PRIMARY KEY (scope, key)
                );

                CREATE TABLE IF NOT EXISTS watchlist_items (
                    symbol TEXT PRIMARY KEY,
                    market TEXT NOT NULL,
                    name TEXT NOT NULL DEFAULT '',
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    note TEXT NOT NULL DEFAULT '',
                    created_at INTEGER NOT NULL
                );

                CREATE TABLE IF NOT EXISTS chart_drawings (
                    id TEXT PRIMARY KEY,
                    symbol TEXT NOT NULL,
                    timeframe TEXT NOT NULL,
                    tool_type TEXT NOT NULL,
                    payload_json TEXT NOT NULL,
                    updated_at INTEGER NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_drawings_sym_tf
                    ON chart_drawings(symbol, timeframe);

                CREATE TABLE IF NOT EXISTS screener_backtests (
                    id TEXT PRIMARY KEY,
                    run_at INTEGER NOT NULL,
                    backtest_date TEXT NOT NULL,
                    mode TEXT NOT NULL,
                    params_json TEXT NOT NULL,
                    summary_json TEXT NOT NULL,
                    items_json TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_backtests_run_at
                    ON screener_backtests(run_at DESC);

                CREATE TABLE IF NOT EXISTS query_history (
                    symbol TEXT PRIMARY KEY,
                    market TEXT NOT NULL,
                    name TEXT NOT NULL DEFAULT '',
                    last_viewed_at INTEGER NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_query_history_viewed
                    ON query_history(last_viewed_at DESC);
                """
            )

    # --- Settings (with scope isolation: global / desktop_layout / mobile_layout) ---

    def put_settings(
        self,
        scope: SettingScope,
        entries: dict[str, Any],
        *,
        updated_at: int | None = None,
        force: bool = False,
    ) -> int:
        ts = int(updated_at or time.time() * 1000)
        with self._connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            try:
                for key, val in entries.items():
                    row = conn.execute(
                        "SELECT updated_at FROM user_settings WHERE scope=? AND key=?",
                        (scope, key),
                    ).fetchone()
                    if row is not None and not force and int(row["updated_at"]) > ts:
                        continue
                    conn.execute(
                        """
                        INSERT INTO user_settings(scope, key, value_json, updated_at)
                        VALUES(?, ?, ?, ?)
                        ON CONFLICT(scope, key) DO UPDATE SET
                            value_json = excluded.value_json,
                            updated_at = excluded.updated_at
                        """,
                        (scope, key, json.dumps(val, ensure_ascii=False), ts),
                    )
                conn.execute("COMMIT")
            except Exception:
                conn.execute("ROLLBACK")
                raise
        return self.get_settings_latest_ts()

    def get_settings(self, scope: SettingScope | None = None) -> dict[str, Any]:
        with self._connect() as conn:
            if scope:
                rows = conn.execute(
                    "SELECT scope, key, value_json, updated_at FROM user_settings WHERE scope=?",
                    (scope,),
                ).fetchall()
            else:
                rows = conn.execute("SELECT scope, key, value_json, updated_at FROM user_settings").fetchall()
        result: dict[str, dict[str, Any]] = {}
        latest_ts = 0
        for r in rows:
            sc = str(r["scope"])
            result.setdefault(sc, {})[str(r["key"])] = json.loads(str(r["value_json"]))
            latest_ts = max(latest_ts, int(r["updated_at"]))
        return {"updatedAt": latest_ts, "scopes": result}

    def get_settings_latest_ts(self) -> int:
        with self._connect() as conn:
            row = conn.execute("SELECT MAX(updated_at) AS max_ts FROM user_settings").fetchone()
        return int(row["max_ts"]) if row and row["max_ts"] is not None else 0

    # --- Watchlist ---

    def replace_watchlist(self, items: list[dict[str, Any]]) -> list[dict[str, Any]]:
        now_ms = int(time.time() * 1000)
        with self._connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            try:
                conn.execute("DELETE FROM watchlist_items")
                for idx, item in enumerate(items):
                    conn.execute(
                        """
                        INSERT INTO watchlist_items(symbol, market, name, sort_order, note, created_at)
                        VALUES(?, ?, ?, ?, ?, ?)
                        """,
                        (
                            str(item["symbol"]).strip().upper(),
                            str(item.get("market") or "tse"),
                            str(item.get("name") or ""),
                            int(item.get("sortOrder", idx)),
                            str(item.get("note") or ""),
                            int(item.get("createdAt") or now_ms),
                        ),
                    )
                conn.execute("COMMIT")
            except Exception:
                conn.execute("ROLLBACK")
                raise
        return self.list_watchlist()

    def list_watchlist(self) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT symbol, market, name, sort_order, note, created_at
                FROM watchlist_items
                ORDER BY sort_order ASC, created_at ASC
                """
            ).fetchall()
        return [
            {
                "symbol": str(r["symbol"]),
                "market": str(r["market"]),
                "name": str(r["name"]),
                "sortOrder": int(r["sort_order"]),
                "note": str(r["note"]),
                "createdAt": int(r["created_at"]),
            }
            for r in rows
        ]

    # --- Chart Drawings ---

    def upsert_drawing(
        self,
        *,
        drawing_id: str,
        symbol: str,
        timeframe: str,
        tool_type: str,
        payload: dict[str, Any],
        updated_at: int | None = None,
    ) -> None:
        ts = int(updated_at or time.time() * 1000)
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO chart_drawings(id, symbol, timeframe, tool_type, payload_json, updated_at)
                VALUES(?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    tool_type = excluded.tool_type,
                    payload_json = excluded.payload_json,
                    updated_at = excluded.updated_at
                """,
                (
                    drawing_id,
                    symbol.strip().upper(),
                    timeframe,
                    tool_type,
                    json.dumps(payload, ensure_ascii=False),
                    ts,
                ),
            )

    def list_drawings(self, symbol: str, timeframe: str | None = None) -> list[dict[str, Any]]:
        sym = symbol.strip().upper()
        with self._connect() as conn:
            if timeframe:
                rows = conn.execute(
                    """
                    SELECT id, symbol, timeframe, tool_type, payload_json, updated_at
                    FROM chart_drawings WHERE symbol=? AND timeframe=?
                    ORDER BY updated_at ASC
                    """,
                    (sym, timeframe),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT id, symbol, timeframe, tool_type, payload_json, updated_at
                    FROM chart_drawings WHERE symbol=?
                    ORDER BY updated_at ASC
                    """,
                    (sym,),
                ).fetchall()
        return [
            {
                "id": str(r["id"]),
                "symbol": str(r["symbol"]),
                "timeframe": str(r["timeframe"]),
                "toolType": str(r["tool_type"]),
                "payload": json.loads(str(r["payload_json"])),
                "updatedAt": int(r["updated_at"]),
            }
            for r in rows
        ]

    def delete_drawing(self, drawing_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM chart_drawings WHERE id=?", (drawing_id,))
            return cur.rowcount > 0

    def clear_drawings(self, symbol: str, timeframe: str | None = None) -> int:
        sym = symbol.strip().upper()
        with self._connect() as conn:
            if timeframe:
                cur = conn.execute(
                    "DELETE FROM chart_drawings WHERE symbol=? AND timeframe=?",
                    (sym, timeframe),
                )
            else:
                cur = conn.execute("DELETE FROM chart_drawings WHERE symbol=?", (sym,))
            return cur.rowcount

    # --- Screener Backtest History ---

    def save_backtest(
        self,
        *,
        record_id: str,
        backtest_date: str,
        mode: str,
        params: dict[str, Any],
        summary: dict[str, Any],
        items: list[dict[str, Any]],
        run_at: int | None = None,
        max_records: int = 200,
    ) -> None:
        ts = int(run_at or time.time() * 1000)
        with self._connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            try:
                conn.execute(
                    """
                    INSERT OR REPLACE INTO screener_backtests
                        (id, run_at, backtest_date, mode, params_json, summary_json, items_json)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        record_id,
                        ts,
                        backtest_date,
                        mode,
                        json.dumps(params, ensure_ascii=False),
                        json.dumps(summary, ensure_ascii=False),
                        json.dumps(items, ensure_ascii=False),
                    ),
                )
                conn.execute(
                    """
                    DELETE FROM screener_backtests
                    WHERE id NOT IN (
                        SELECT id FROM screener_backtests ORDER BY run_at DESC LIMIT ?
                    )
                    """,
                    (max_records,),
                )
                conn.execute("COMMIT")
            except Exception:
                conn.execute("ROLLBACK")
                raise

    def list_backtests(self, limit: int = 100) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT id, run_at, backtest_date, mode, params_json, summary_json, items_json
                FROM screener_backtests
                ORDER BY run_at DESC
                LIMIT ?
                """,
                (limit,),
            ).fetchall()
        return [
            {
                "id": str(r["id"]),
                "runAt": int(r["run_at"]),
                "backtestDate": str(r["backtest_date"]),
                "mode": str(r["mode"]),
                "params": json.loads(str(r["params_json"])),
                "summary": json.loads(str(r["summary_json"])),
                "items": json.loads(str(r["items_json"])),
            }
            for r in rows
        ]

    def delete_backtest(self, record_id: str | None = None, *, clear_all: bool = False) -> int:
        with self._connect() as conn:
            if clear_all:
                cur = conn.execute("DELETE FROM screener_backtests")
                return cur.rowcount
            if record_id:
                cur = conn.execute("DELETE FROM screener_backtests WHERE id=?", (record_id,))
                return cur.rowcount
        return 0

    # --- Query History (150 recent symbols) ---

    def record_query_history(self, symbol: str, market: str, name: str = "", *, max_items: int = 150) -> None:
        ts = int(time.time() * 1000)
        with self._connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            try:
                conn.execute(
                    """
                    INSERT INTO query_history(symbol, market, name, last_viewed_at)
                    VALUES(?, ?, ?, ?)
                    ON CONFLICT(symbol) DO UPDATE SET
                        market = excluded.market,
                        name = CASE WHEN excluded.name != '' THEN excluded.name ELSE query_history.name END,
                        last_viewed_at = excluded.last_viewed_at
                    """,
                    (symbol.strip().upper(), market, name, ts),
                )
                conn.execute(
                    """
                    DELETE FROM query_history
                    WHERE symbol NOT IN (
                        SELECT symbol FROM query_history ORDER BY last_viewed_at DESC LIMIT ?
                    )
                    """,
                    (max_items,),
                )
                conn.execute("COMMIT")
            except Exception:
                conn.execute("ROLLBACK")
                raise

    def list_query_history(self, limit: int = 150) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT symbol, market, name, last_viewed_at
                FROM query_history
                ORDER BY last_viewed_at DESC
                LIMIT ?
                """,
                (limit,),
            ).fetchall()
        return [
            {
                "symbol": str(r["symbol"]),
                "market": str(r["market"]),
                "name": str(r["name"]),
                "lastViewedAt": int(r["last_viewed_at"]),
            }
            for r in rows
        ]
