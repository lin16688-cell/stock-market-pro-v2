"""End-to-end API tests: CF Access auth, Gate 1 -> WS Hub broadcast, bars, screener, settings."""

from __future__ import annotations

import json
from pathlib import Path

from fastapi.testclient import TestClient

from api.config import ApiSettings
from api.main import create_app
from desktop_agent import parse_xq_symbol_list_xml, to_xq_dde_symbol

GOLDEN_PATH = Path(__file__).resolve().parent / "golden" / "fixtures" / "real_market_samples.json"


def _create_seeded_app(tmp_path: Path):
    settings = ApiSettings(data_dir=tmp_path / "data_local")
    test_app = create_app(settings)
    golden = json.loads(GOLDEN_PATH.read_text(encoding="utf-8"))
    for _sym, entry in golden["symbols"].items():
        test_app.state.warehouse.upsert_daily_bars(entry["bars"], source="twse_official")
    test_app.state.warehouse.upsert_symbols(
        [
            {"code": "2330", "name": "台積電", "market": "tse", "sector": "上市 · 半導體"},
            {"code": "6190", "name": "萬泰科", "market": "otc", "sector": "上櫃 · 電子零組件"},
            {"code": "TAIEX", "name": "加權指數", "market": "idx", "sector": "指數"},
            {"code": "FITXN*1", "name": "台指期近全", "market": "fut", "sector": "期貨"},
        ]
    )
    return test_app


def test_remote_request_without_cf_access_jwt_is_blocked_401(tmp_path: Path) -> None:
    test_app = _create_seeded_app(tmp_path)
    with TestClient(test_app) as client:
        # Local loopback succeeds
        r_local = client.get("/api/v2/settings")
        assert r_local.status_code == 200

        # Simulated Cloudflare Tunnel remote traffic without Cf-Access-Jwt-Assertion is blocked
        r_remote = client.get("/api/v2/settings", headers={"CF-Connecting-IP": "203.0.113.10"})
        assert r_remote.status_code == 401


def test_single_ws_hub_receives_audited_gate1_broadcast(tmp_path: Path) -> None:
    test_app = _create_seeded_app(tmp_path)
    with TestClient(test_app) as client:
        with client.websocket_connect("/api/v2/ws/hub") as ws:
            welcome = ws.receive_json()
            assert welcome["type"] == "WELCOME"
            assert len(welcome["snapshot"]) == 4

            # Subscribe specifically to 6190 quotes over the single multiplexed connection
            ws.send_text(json.dumps({"action": "SUBSCRIBE", "channel": "quote", "symbol": "6190"}))
            ack = ws.receive_json()
            assert ack["action"] == "SUBSCRIBED"

            # Desktop agent pushes a real quote via loopback POST -> Gate 1 -> WS broadcast
            r = client.post(
                "/api/v2/quotes/ingest",
                json={
                    "source": "xq_dde",
                    "exchangeTs": 1797053400000,
                    "quote": {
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
                },
            )
            assert r.status_code == 200
            assert r.json()["accepted"] is True

            msg = ws.receive_json()
            assert msg["channel"] == "quote"
            assert msg["symbol"] == "6190"
            assert msg["seq"] >= 5
            assert msg["payload"]["limitState"] == "down"

            # Anomaly >15% spike is rejected at Gate 1 and NEVER pushed to WS
            r_bad = client.post(
                "/api/v2/quotes/ingest",
                json={
                    "source": "yahoo",
                    "quote": {
                        "symbol": "6190",
                        "market": "otc",
                        "price": 99.0,
                        "prevClose": 66.8,
                        "tradeDate": "2026-12-11",
                    },
                },
            )
            assert r_bad.status_code == 200
            assert r_bad.json()["accepted"] is False


def test_bars_indicators_screener_and_scoped_settings(tmp_path: Path) -> None:
    test_app = _create_seeded_app(tmp_path)
    with TestClient(test_app) as client:
        r_bars = client.get("/api/v2/symbols/2330/bars?limit=120")
        assert r_bars.status_code == 200
        body = r_bars.json()
        assert body["count"] == 120
        assert "best_auto_ma" in body["indicators"]
        assert "rs_macd" in body["indicators"]
        assert "aiScore" in body["aiDiagnosis"]

        r_scr = client.post("/api/v2/screener/run", json={"mode": "all", "sensitivity": "normal"})
        assert r_scr.status_code == 200
        assert r_scr.json()["scannedCount"] == 4

        # Desktop and mobile layout settings remain strictly isolated
        client.put("/api/v2/settings", json={"scope": "desktop_layout", "entries": {"split": 66.5}})
        client.put("/api/v2/settings", json={"scope": "mobile_layout", "entries": {"fontScale": 105}})
        got = client.get("/api/v2/settings").json()
        assert got["scopes"]["desktop_layout"]["split"] == 66.5
        assert got["scopes"]["mobile_layout"]["fontScale"] == 105


def test_xq_symbol_list_xml_parser_sanitizes_groups() -> None:
    xml_sample = (
        '<?xml version="1.0" encoding="Big5"?>'
        '<Root><Group Name="熱門股">'
        '<Symbol ID="2330.TW" Name="台積電" />'
        '<Symbol ID="6190.TW" Name="萬泰科" />'
        "</Group></Root>"
    ).encode("cp950")
    groups = parse_xq_symbol_list_xml(xml_sample)
    assert len(groups) == 1
    assert groups[0]["name"] == "熱門股"
    assert [s["symbol"] for s in groups[0]["symbols"]] == ["2330", "6190"]
    assert to_xq_dde_symbol("TAIEX", "idx") == "TSE.TW"
    assert to_xq_dde_symbol("FITXN*1", "fut") == "FITXN*1.TF"
    assert to_xq_dde_symbol("2330", "tse") == "2330.TW"


def test_special_rankings_investment_report_and_clear_rejections(tmp_path: Path) -> None:
    test_app = _create_seeded_app(tmp_path)
    with TestClient(test_app) as client:
        r_spec = client.get("/api/v2/market/special?tab=byVol")
        assert r_spec.status_code == 200
        assert len(r_spec.json()["tabs"]) == 14
        assert r_spec.json()["count"] == 4

        r_rep = client.post("/api/v2/screener/report")
        assert r_rep.status_code == 200
        rep = r_rep.json()
        assert "TAIEX" in rep["benchmarks"]
        assert rep["breadth"]["total"] == 4

        # Trigger a backend rejection then clear it
        client.post(
            "/api/v2/quotes/ingest",
            json={"source": "yahoo", "quote": {"symbol": "2330", "market": "tse", "price": -1}},
        )
        assert client.get("/api/v2/health").json()["gateway"]["rejectionCount"] >= 1
        r_clr = client.post("/api/v2/gateway/clear-rejections")
        assert r_clr.status_code == 200
        assert client.get("/api/v2/health").json()["gateway"]["rejectionCount"] == 0
