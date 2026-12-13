"""Typed settings for FastAPI BFF (binds 127.0.0.1 by default, supports Cloudflare Access)."""

from __future__ import annotations

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class ApiSettings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="SMP_", env_file=".env", extra="ignore")

    host: str = "127.0.0.1"
    port: int = 8765
    data_dir: Path = Path(__file__).resolve().parents[4] / "data_local"
    web_dist_dir: Path = Path(__file__).resolve().parents[3] / "web" / "dist"
    cors_origins: list[str] = [
        "http://127.0.0.1:5173",
        "http://localhost:5173",
        "http://127.0.0.1:8765",
        "http://localhost:8765",
        "http://127.0.0.1:8766",
        "http://localhost:8766",
        "https://lin16688-cell.github.io",
    ]
    # Cloudflare Access Zero Trust settings (for remote requests via Named Tunnel)
    cf_access_team_domain: str = ""
    cf_access_aud: str = ""
    allow_remote_without_cf_access: bool = False
    max_ws_clients: int = 32
