"""Application configuration and F-drive path management for ZOR Sentinel."""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


def _default_project_root() -> Path:
    # backend/app/config.py -> project root F:\app\ZOR-SENTINEL
    return Path(__file__).resolve().parents[2]


class AppSettings(BaseSettings):
    """Runtime settings loaded from environment / .env without hardcoded secrets."""

    model_config = SettingsConfigDict(
        env_prefix="ZOR_",
        env_file=str(_default_project_root() / "backend" / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    api_version: str = "1.0.0"
    schema_version: str = "1.0.0"
    service_name: str = "zor-sentinel-backend"

    host: str = Field(default="127.0.0.1")
    port: int = Field(default=8765, ge=1024, le=65535)

    project_root: Path = Field(default_factory=_default_project_root)
    data_dir: Path = Field(default_factory=lambda: _default_project_root() / "data")
    log_dir: Path = Field(default_factory=lambda: _default_project_root() / "data" / "logs")
    db_path: Path = Field(default_factory=lambda: _default_project_root() / "data" / "zor_sentinel.db")
    lhm_dir: Path = Field(default_factory=lambda: _default_project_root() / "backend" / "vendor" / "lhm")
    bridge_exe_path: Path = Field(
        default_factory=lambda: _default_project_root() / "backend" / "sensor_bridge" / "bin" / "ZorSensorBridge.exe"
    )
    frontend_dist_dir: Path = Field(default_factory=lambda: _default_project_root() / "frontend" / "dist")
    serve_frontend: bool = True

    # Explicit CORS & Origin policy (local-first + optional Tailscale origins via env)
    allowed_origins: List[str] = Field(
        default_factory=lambda: [
            "http://127.0.0.1:8765",
            "http://localhost:8765",
            "http://127.0.0.1:5173",
            "http://localhost:5173",
            "http://127.0.0.1:4173",
            "http://localhost:4173",
            "http://tauri.localhost",
            "https://tauri.localhost",
            "tauri://localhost",
        ]
    )

    # Request and queue safety bounds
    max_request_body_bytes: int = Field(default=1_048_576, ge=4096)  # 1 MiB
    ws_client_queue_size: int = Field(default=8, ge=2, le=64)
    ws_heartbeat_interval_ms: int = Field(default=15_000, ge=5000, le=60_000)
    stale_after_ms: int = Field(default=5_000, ge=2000, le=30_000)

    # Collector intervals (ms)
    fast_interval_ms: int = Field(default=1000, ge=500, le=10_000)
    thermals_interval_ms: int = Field(default=2000, ge=1000, le=30_000)
    processes_interval_ms: int = Field(default=3000, ge=1000, le=30_000)
    battery_interval_ms: int = Field(default=5000, ge=2000, le=60_000)
    inventory_interval_ms: int = Field(default=30_000, ge=10_000, le=300_000)

    # Security & session defaults
    session_ttl_hours: int = Field(default=12, ge=1, le=168)
    command_ttl_seconds: int = Field(default=60, ge=15, le=300)
    login_rate_limit_attempts: int = Field(default=8, ge=3, le=50)
    login_rate_limit_window_seconds: int = Field(default=300, ge=60, le=3600)
    cookie_secure: bool = False  # Set true when served behind Tailscale HTTPS reverse proxy

    # Retention defaults
    default_retention_days: int = Field(default=30, ge=1, le=365)
    memory_ring_capacity: int = Field(default=900, ge=60, le=3600)  # 15 mins @ 1s

    # Test-only safeguard: never allow destructive OS shutdown in test runs
    disable_power_execution: bool = Field(
        default_factory=lambda: os.environ.get("ZOR_DISABLE_POWER_EXECUTION", "").lower() in ("1", "true", "yes")
    )

    def ensure_directories(self) -> None:
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.log_dir.mkdir(parents=True, exist_ok=True)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)


@lru_cache(maxsize=1)
def get_settings() -> AppSettings:
    settings = AppSettings()
    settings.ensure_directories()
    return settings
