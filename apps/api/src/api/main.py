"""FastAPI v2 BFF: Dual-Gate market data hub, single WS/SSE channel, and Cloudflare Access guard."""

from __future__ import annotations

import asyncio
import json
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Any, Literal

from fastapi import Depends, FastAPI, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from data_pipeline import (
    CnyesProvider,
    MarketGateway,
    ThrottledHttpClient,
    TpexOfficialProvider,
    TwseOfficialProvider,
    YahooProvider,
)
from desktop_agent import load_sanitized_xq_groups
from quant_engine import SCREENER_CONDITIONS, QuantEngine, scan_universe
from shared_contracts import DataSource, resolve_symbol_market
from shared_contracts.market_rules import TW_TZ
from storage import AppStateStore, MarketWarehouse

from .config import ApiSettings
from .hub import SingleChannelHub, SingleflightCache
from .market_catalog import (
    build_investment_report,
    build_special_rankings,
    fetch_global_quotes_catalog,
)
from .security import CloudflareAccessVerifier, enforce_request_auth


class HealthResponse(BaseModel):
    status: Literal["ok"]
    version: str
    server_time: str
    architecture: str
    active_clients: int
    indicator_plugins: list[str]
    warehouse: dict[str, int]
    gateway: dict[str, Any]


class QuoteIngestRequest(BaseModel):
    source: DataSource = DataSource.XQ_DDE
    exchange_ts: int | None = Field(default=None, alias="exchangeTs")
    quote: dict[str, Any]


class SubscribeRequest(BaseModel):
    symbol: str = Field(min_length=1, max_length=32)
    market: str = ""
    name: str = ""


class IndicatorComputeRequest(BaseModel):
    symbol: str = Field(min_length=1, max_length=32)
    plugin_ids: list[str] | None = Field(default=None, alias="pluginIds")
    params_by_id: dict[str, dict[str, Any]] | None = Field(default=None, alias="paramsById")
    adj: bool = True
    limit: int = Field(default=300, ge=30, le=3000)


class ScreenerRequest(BaseModel):
    mode: Literal["ai_buy", "ai_sell", "all", "custom"] = "ai_buy"
    sensitivity: Literal["strict", "normal", "loose"] = "normal"
    backtest_date: str | None = Field(default=None, alias="backtestDate")
    adj: bool = True
    symbols: list[str] | None = None
    conditions: list[str] | None = None
    logic: Literal["AND", "OR"] = "AND"
    exclude_etf: bool = Field(default=False, alias="excludeEtf")


class SnapshotPublishRequest(BaseModel):
    push_pages_data: bool = Field(default=False, alias="pushPagesData")
    max_symbols: int = Field(default=80, ge=5, le=500, alias="maxSymbols")


class SettingsUpdateRequest(BaseModel):
    scope: Literal["global", "desktop_layout", "mobile_layout"] = "global"
    entries: dict[str, Any]
    updated_at: int | None = Field(default=None, alias="updatedAt")
    force: bool = False


class DrawingUpsertRequest(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    symbol: str = Field(min_length=1, max_length=32)
    timeframe: str = Field(default="1D", min_length=1, max_length=8)
    tool_type: str = Field(alias="toolType")
    payload: dict[str, Any]


class WatchlistReplaceRequest(BaseModel):
    items: list[dict[str, Any]]


def create_app(settings: ApiSettings | None = None) -> FastAPI:
    cfg = settings or ApiSettings()
    cfg.data_dir.mkdir(parents=True, exist_ok=True)

    state_store = AppStateStore(cfg.data_dir / "app.db")
    warehouse = MarketWarehouse(cfg.data_dir / "warehouse")
    gateway = MarketGateway()
    quant = QuantEngine()
    hub = SingleChannelHub(max_clients=cfg.max_ws_clients)
    singleflight = SingleflightCache()
    http_client = ThrottledHttpClient()
    twse_provider = TwseOfficialProvider(http_client)
    tpex_provider = TpexOfficialProvider(http_client)
    yahoo_provider = YahooProvider(http_client)
    cnyes_provider = CnyesProvider(http_client)
    cf_verifier = CloudflareAccessVerifier(cfg)

    def _seed_gateway_from_warehouse() -> None:
        """Seed Gate 1 with latest warehouse close as P5 fallback for after-hours quote tables."""
        for sym in warehouse.list_available_symbols()[:200]:
            bars = warehouse.get_daily_bars(sym, limit=2)
            if not bars:
                continue
            last = bars[-1]
            prev = bars[-2] if len(bars) >= 2 else None
            gateway.ingest_quote(
                {
                    "symbol": sym,
                    "market": last["market"],
                    "price": last["close"],
                    "open": last["open"],
                    "high": last["high"],
                    "low": last["low"],
                    "prevClose": prev["close"] if prev else last["open"],
                    "volume": last["volume"],
                    "amount": last.get("amount"),
                    "tradeDate": last["tradeDate"],
                },
                source=DataSource.STATIC_SNAPSHOT,
                exchange_ts=int(last["ts"]),
            )

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        _seed_gateway_from_warehouse()
        try:
            yield
        finally:
            await http_client.close()
            warehouse.close()

    api_app = FastAPI(
        title="Taiwan Stock Market Pro Dashboard v2 API",
        version="2.0.0-alpha.0",
        description="Single multiplexed channel BFF with Dual-Gate market data auditing.",
        lifespan=lifespan,
    )

    api_app.state.settings = cfg
    api_app.state.state_store = state_store
    api_app.state.warehouse = warehouse
    api_app.state.gateway = gateway
    api_app.state.quant = quant
    api_app.state.hub = hub

    api_app.add_middleware(
        CORSMiddleware,
        allow_origins=cfg.cors_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "Authorization", "Cf-Access-Jwt-Assertion"],
    )

    def require_auth(request: Request) -> dict[str, object]:
        return enforce_request_auth(request, cfg, cf_verifier)

    @api_app.get("/api/v2/health", response_model=HealthResponse, tags=["system"])
    async def get_health() -> HealthResponse:
        return HealthResponse(
            status="ok",
            version=api_app.version,
            server_time=datetime.now(TW_TZ).isoformat(),
            architecture="dual-gate-single-channel-v2",
            active_clients=hub.active_client_count,
            indicator_plugins=quant.registry.list_ids(),
            warehouse=warehouse.stats(),
            gateway=gateway.health_report(),
        )

    @api_app.get("/api/v2/symbols", tags=["market"])
    async def search_symbols(
        q: str = Query(default="", max_length=32),
        limit: int = Query(default=50, ge=1, le=5000),
        _auth: dict[str, object] = Depends(require_auth),
    ) -> dict[str, Any]:
        items = warehouse.search_symbols(q, limit=limit)
        return {"count": len(items), "items": items}

    @api_app.get("/api/v2/symbols/{code}/bars", tags=["market"])
    async def get_symbol_bars(
        code: str,
        tf: str = Query(default="1D"),
        adj: bool = Query(default=True),
        limit: int = Query(default=300, ge=10, le=3000),
        include_indicators: bool = Query(default=True),
        _auth: dict[str, object] = Depends(require_auth),
    ) -> dict[str, Any]:
        sym = code.strip().upper()
        bars = warehouse.get_daily_bars(sym, limit=limit)
        if not bars:
            # On-demand fetch from Yahoo via singleflight if not yet cached locally
            market = resolve_symbol_market(sym)
            try:
                fetched = await singleflight.get_or_fetch(
                    f"bars:{sym}",
                    ttl_sec=60.0,
                    fetcher=lambda: yahoo_provider.fetch_daily_bars(sym, market=market),
                )
                if fetched:
                    warehouse.upsert_daily_bars(fetched, source="yahoo")
                    bars = warehouse.get_daily_bars(sym, limit=limit)
            except Exception:
                bars = []

        if not bars:
            raise HTTPException(status_code=404, detail=f"No historical bars found for {sym}")

        state_store.record_query_history(sym, bars[-1]["market"])
        resp: dict[str, Any] = {
            "symbol": sym,
            "market": bars[-1]["market"],
            "timeframe": tf,
            "adj": adj,
            "count": len(bars),
            "bars": bars,
            "chips": warehouse.get_chips(sym, limit=40),
            "fundamentals": warehouse.get_fundamentals(sym, limit=8),
            "latestQuote": gateway.snapshot_quotes().get(sym),
        }
        if include_indicators:
            resp["indicators"] = quant.compute(bars, adj=adj)
            resp["aiDiagnosis"] = quant.evaluate_ai_score(bars, adj=adj)
        return resp

    @api_app.post("/api/v2/indicators/compute", tags=["quant"])
    async def compute_indicators(
        body: IndicatorComputeRequest,
        _auth: dict[str, object] = Depends(require_auth),
    ) -> dict[str, Any]:
        sym = body.symbol.strip().upper()
        bars = warehouse.get_daily_bars(sym, limit=body.limit)
        if not bars:
            raise HTTPException(status_code=404, detail=f"No bars available for {sym}")
        return {
            "symbol": sym,
            "adj": body.adj,
            "barCount": len(bars),
            "indicators": quant.compute(
                bars, plugin_ids=body.plugin_ids, params_by_id=body.params_by_id, adj=body.adj
            ),
            "aiDiagnosis": quant.evaluate_ai_score(bars, adj=body.adj),
        }

    @api_app.post("/api/v2/quotes/subscribe", tags=["quotes"])
    async def subscribe_quote(
        body: SubscribeRequest,
        _auth: dict[str, object] = Depends(require_auth),
    ) -> dict[str, Any]:
        market = resolve_symbol_market(body.symbol, hint=body.market)
        entry = hub.register_symbol(body.symbol, market=market, name=body.name)
        return {"ok": True, "subscribed": entry}

    @api_app.get("/api/v2/quotes/subscribed", tags=["quotes"])
    async def list_subscribed_quotes(
        _auth: dict[str, object] = Depends(require_auth),
    ) -> dict[str, Any]:
        items = hub.list_subscribed_symbols()
        return {"count": len(items), "items": items}

    @api_app.post("/api/v2/gateway/clear-rejections", tags=["system"])
    async def clear_gateway_rejections(
        _auth: dict[str, object] = Depends(require_auth),
    ) -> dict[str, Any]:
        cleared = gateway.clear_rejections()
        return {"ok": True, "cleared": cleared}

    @api_app.post("/api/v2/quotes/ingest", tags=["quotes"])
    async def ingest_quote(
        body: QuoteIngestRequest,
        _auth: dict[str, object] = Depends(require_auth),
    ) -> dict[str, Any]:
        """Receive live quotes (e.g., from non-elevated XQ desktop-agent), validate via Gate 1, broadcast."""
        env = gateway.ingest_quote(body.quote, source=body.source, exchange_ts=body.exchange_ts)
        if env is None:
            return {"ok": False, "accepted": False, "gateway": gateway.health_report()}
        await hub.broadcast_envelope(env)
        return {"ok": True, "accepted": True, "envelope": env.model_dump(by_alias=True)}

    @api_app.get("/api/v2/quotes/snapshot", tags=["quotes"])
    async def get_quotes_snapshot(
        _auth: dict[str, object] = Depends(require_auth),
    ) -> dict[str, Any]:
        return {
            "quotes": gateway.snapshot_quotes(),
            "gateway": gateway.health_report(),
            "settingsUpdatedAt": state_store.get_settings_latest_ts(),
        }

    @api_app.get("/api/v2/market/snapshot", tags=["market"])
    async def get_market_snapshot(
        force: bool = Query(default=False),
        _auth: dict[str, object] = Depends(require_auth),
    ) -> dict[str, Any]:
        async def _load() -> list[dict[str, Any]]:
            parts: list[Any] = list(
                await asyncio.gather(
                    twse_provider.fetch_market_snapshot(),
                    tpex_provider.fetch_market_snapshot(),
                    return_exceptions=True,
                )
            )
            merged: list[dict[str, Any]] = []
            for part in parts:
                if isinstance(part, list):
                    merged.extend(part)
            return merged

        rows = await singleflight.get_or_fetch("market_snapshot", ttl_sec=120.0, fetcher=_load, force=force)
        return {"count": len(rows), "items": rows}

    @api_app.get("/api/v2/market/xq-groups", tags=["market"])
    async def get_xq_groups(
        _auth: dict[str, object] = Depends(require_auth),
    ) -> dict[str, Any]:
        return load_sanitized_xq_groups()

    @api_app.get("/api/v2/market/global", tags=["market"])
    async def get_global_quotes(
        cat: str | None = Query(default=None),
        force: bool = Query(default=False),
        _auth: dict[str, object] = Depends(require_auth),
    ) -> dict[str, Any]:
        return await singleflight.get_or_fetch(
            f"global:{cat or 'all'}",
            ttl_sec=15.0,
            fetcher=lambda: fetch_global_quotes_catalog(cnyes_provider, gateway, category=cat),
            force=force,
        )

    @api_app.get("/api/v2/market/special", tags=["market"])
    async def get_special_rankings(
        tab: str = Query(default="byVol"),
        limit: int = Query(default=30, ge=5, le=100),
        _auth: dict[str, object] = Depends(require_auth),
    ) -> dict[str, Any]:
        return build_special_rankings(warehouse, gateway, tab=tab, limit=limit)

    @api_app.post("/api/v2/screener/report", tags=["quant"])
    async def run_investment_report_endpoint(
        adj: bool = Query(default=True),
        _auth: dict[str, object] = Depends(require_auth),
    ) -> dict[str, Any]:
        return build_investment_report(warehouse, quant, adj=adj)

    @api_app.get("/api/v2/screener/conditions", tags=["quant"])
    async def list_screener_conditions(
        _auth: dict[str, object] = Depends(require_auth),
    ) -> dict[str, Any]:
        return {"count": len(SCREENER_CONDITIONS), "items": SCREENER_CONDITIONS}

    @api_app.post("/api/v2/screener/run", tags=["quant"])
    async def run_screener(
        body: ScreenerRequest,
        _auth: dict[str, object] = Depends(require_auth),
    ) -> dict[str, Any]:
        syms = (
            [s.strip().upper() for s in body.symbols] if body.symbols else warehouse.list_available_symbols()
        )
        bars_map = {s: warehouse.get_daily_bars(s, limit=750) for s in syms}
        result = scan_universe(
            bars_map,
            mode=body.mode,
            sensitivity=body.sensitivity,
            backtest_date=body.backtest_date,
            adj=body.adj,
            selected_conditions=body.conditions,
            logic=body.logic,
            exclude_etf=body.exclude_etf,
            engine=quant,
        )
        if body.backtest_date:
            rec_id = f"bt-{int(time.time() * 1000)}"
            state_store.save_backtest(
                record_id=rec_id,
                backtest_date=body.backtest_date,
                mode=body.mode,
                params=body.model_dump(by_alias=True),
                summary={
                    "scannedCount": result["scannedCount"],
                    "matchedCount": result["matchedCount"],
                    **(result.get("backtestSummary") or {}),
                },
                items=result["items"][:50],
            )
            result["savedRecordId"] = rec_id
        return result

    @api_app.post("/api/v2/snapshot/publish", tags=["system"])
    async def publish_static_snapshot_endpoint(
        body: SnapshotPublishRequest,
        _auth: dict[str, object] = Depends(require_auth),
    ) -> dict[str, Any]:
        """Export XQ/warehouse real data to split static JSON snapshot (optional pages-data push)."""
        import subprocess
        import sys
        from pathlib import Path

        repo_root = Path(__file__).resolve().parents[4]
        script = repo_root / "infra" / "scripts" / "publish_static_snapshot.py"
        if not script.exists():
            raise HTTPException(status_code=404, detail="Snapshot publisher script not found")

        cmd = [
            sys.executable,
            str(script),
            "--data-dir",
            str(cfg.data_dir),
            "--max-symbols",
            str(body.max_symbols),
        ]
        if body.push_pages_data:
            cmd.append("--push-pages-data")
        proc = await asyncio.to_thread(
            subprocess.run, cmd, capture_output=True, text=True, check=False, timeout=180
        )
        if proc.returncode != 0:
            raise HTTPException(status_code=500, detail=proc.stderr.strip() or proc.stdout.strip())
        return {"ok": True, "output": proc.stdout.strip()}

    @api_app.get("/api/v2/screener/backtests", tags=["quant"])
    async def list_backtests(
        limit: int = Query(default=100, ge=1, le=200),
        _auth: dict[str, object] = Depends(require_auth),
    ) -> dict[str, Any]:
        records = state_store.list_backtests(limit=limit)
        return {"count": len(records), "records": records}

    @api_app.delete("/api/v2/screener/backtests/{record_id}", tags=["quant"])
    async def delete_backtest(
        record_id: str,
        _auth: dict[str, object] = Depends(require_auth),
    ) -> dict[str, Any]:
        deleted = state_store.delete_backtest(record_id)
        return {"ok": True, "deleted": deleted}

    # --- Settings / Watchlist / Drawings / Query History ---

    @api_app.get("/api/v2/settings", tags=["user"])
    async def get_settings(
        scope: str | None = Query(default=None),
        _auth: dict[str, object] = Depends(require_auth),
    ) -> dict[str, Any]:
        return state_store.get_settings(scope)

    @api_app.put("/api/v2/settings", tags=["user"])
    async def put_settings(
        body: SettingsUpdateRequest,
        _auth: dict[str, object] = Depends(require_auth),
    ) -> dict[str, Any]:
        saved_ts = state_store.put_settings(
            body.scope, body.entries, updated_at=body.updated_at, force=body.force
        )
        return {"ok": True, "updatedAt": saved_ts}

    @api_app.get("/api/v2/watchlist", tags=["user"])
    async def get_watchlist(_auth: dict[str, object] = Depends(require_auth)) -> dict[str, Any]:
        items = state_store.list_watchlist()
        return {"count": len(items), "items": items}

    @api_app.put("/api/v2/watchlist", tags=["user"])
    async def put_watchlist(
        body: WatchlistReplaceRequest,
        _auth: dict[str, object] = Depends(require_auth),
    ) -> dict[str, Any]:
        items = state_store.replace_watchlist(body.items)
        return {"ok": True, "count": len(items), "items": items}

    @api_app.get("/api/v2/drawings/{symbol}", tags=["user"])
    async def get_drawings(
        symbol: str,
        tf: str | None = Query(default=None),
        _auth: dict[str, object] = Depends(require_auth),
    ) -> dict[str, Any]:
        items = state_store.list_drawings(symbol, tf)
        return {"count": len(items), "items": items}

    @api_app.put("/api/v2/drawings", tags=["user"])
    async def put_drawing(
        body: DrawingUpsertRequest,
        _auth: dict[str, object] = Depends(require_auth),
    ) -> dict[str, Any]:
        state_store.upsert_drawing(
            drawing_id=body.id,
            symbol=body.symbol,
            timeframe=body.timeframe,
            tool_type=body.tool_type,
            payload=body.payload,
        )
        return {"ok": True, "id": body.id}

    @api_app.delete("/api/v2/drawings/{drawing_id}", tags=["user"])
    async def delete_drawing(
        drawing_id: str,
        _auth: dict[str, object] = Depends(require_auth),
    ) -> dict[str, Any]:
        return {"ok": True, "deleted": state_store.delete_drawing(drawing_id)}

    @api_app.get("/api/v2/history", tags=["user"])
    async def get_query_history(_auth: dict[str, object] = Depends(require_auth)) -> dict[str, Any]:
        items = state_store.list_query_history(limit=150)
        return {"count": len(items), "items": items}

    # --- Single Multiplexed Channel: WebSocket + SSE Fallback ---

    @api_app.websocket("/api/v2/ws/hub")
    async def ws_hub(websocket: WebSocket) -> None:
        sess = await hub.connect_ws(websocket)
        try:
            await websocket.send_json(
                {
                    "type": "WELCOME",
                    "serverTime": datetime.now(TW_TZ).isoformat(),
                    "snapshot": gateway.snapshot_quotes(),
                }
            )
            while True:
                raw_text = await websocket.receive_text()
                ack = hub.handle_client_control(sess, raw_text)
                await websocket.send_json(ack)
        except WebSocketDisconnect:
            hub.disconnect_ws(websocket)
        except Exception:
            hub.disconnect_ws(websocket)

    @api_app.get("/api/v2/stream/quotes", tags=["quotes"])
    async def sse_quotes(_auth: dict[str, object] = Depends(require_auth)) -> StreamingResponse:
        queue = hub.register_sse()

        async def _event_gen() -> AsyncIterator[str]:
            try:
                yield f"data: {json.dumps({'type': 'SNAPSHOT', 'quotes': gateway.snapshot_quotes()})}\n\n"
                while True:
                    try:
                        msg = await asyncio.wait_for(queue.get(), timeout=15.0)
                        yield f"data: {json.dumps(msg, ensure_ascii=False)}\n\n"
                    except TimeoutError:
                        yield ": heartbeat\n\n"
            finally:
                hub.unregister_sse(queue)

        return StreamingResponse(
            _event_gen(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
        )

    # Serve built frontend SPA from same origin when available
    if cfg.web_dist_dir.is_dir():
        api_app.mount("/", StaticFiles(directory=str(cfg.web_dist_dir), html=True), name="spa")

    return api_app
