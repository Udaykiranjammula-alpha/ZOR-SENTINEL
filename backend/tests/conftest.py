"""Shared pytest fixtures with isolated temporary databases and disabled OS power execution."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Iterator

import pytest

os.environ["ZOR_DISABLE_POWER_EXECUTION"] = "1"

from app.config import AppSettings
from app.main import create_app
from app.services.database import DatabaseService
from app.services.diagnostics import DiagnosticsEngine
from app.services.security import SecurityService


@pytest.fixture
def project_root() -> Path:
    return Path(__file__).resolve().parents[2]


@pytest.fixture
def isolated_settings(tmp_path: Path, project_root: Path) -> AppSettings:
    data_dir = tmp_path / "data"
    log_dir = data_dir / "logs"
    return AppSettings(
        data_dir=data_dir,
        log_dir=log_dir,
        db_path=data_dir / "test_sentinel.db",
        lhm_dir=project_root / "backend" / "vendor" / "lhm",
        bridge_exe_path=project_root / "backend" / "sensor_bridge" / "bin" / "ZorSensorBridge.exe",
        disable_power_execution=True,
        login_rate_limit_attempts=4,
        login_rate_limit_window_seconds=60,
        command_ttl_seconds=30,
    )


@pytest.fixture
def db_service(isolated_settings: AppSettings) -> Iterator[DatabaseService]:
    isolated_settings.ensure_directories()
    db = DatabaseService(isolated_settings.db_path, ring_capacity=120, default_retention_days=30)
    db.connect_and_migrate()
    yield db
    db.close()


@pytest.fixture
def security_service(db_service: DatabaseService) -> SecurityService:
    return SecurityService(
        db=db_service,
        session_ttl_hours=12,
        command_ttl_seconds=30,
        rate_limit_attempts=4,
        rate_limit_window_seconds=60,
    )


@pytest.fixture
def diagnostics_engine(db_service: DatabaseService) -> DiagnosticsEngine:
    return DiagnosticsEngine(db_service)
