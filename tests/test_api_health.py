"""API health & OpenAPI schema smoke test (isolated tmp_path)."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from api.config import ApiSettings
from api.main import create_app


def test_health_endpoint_and_openapi_generation(tmp_path: Path) -> None:
    test_app = create_app(ApiSettings(data_dir=tmp_path / "data_local"))
    with TestClient(test_app) as client:
        resp = client.get("/api/v2/health")
        assert resp.status_code == 200
        body = resp.json()
        assert body["status"] == "ok"
        assert body["architecture"] == "dual-gate-single-channel-v2"

        schema = test_app.openapi()
        assert "/api/v2/health" in schema["paths"]
