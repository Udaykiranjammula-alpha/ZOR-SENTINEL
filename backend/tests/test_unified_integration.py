from __future__ import annotations

import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi.testclient import TestClient

from app.config import AppSettings
from app.core.origins import is_origin_allowed
from app.main import create_app
from app.services.database import DatabaseService


def test_tailscale_and_local_origin_validation(tmp_path: Path) -> None:
    settings = AppSettings(
        db_path=tmp_path / "db.sqlite",
        log_dir=tmp_path / "logs",
        frontend_dist_dir=tmp_path / "dist",
    )

    assert is_origin_allowed(None, {}, settings) is True
    assert is_origin_allowed("http://127.0.0.1:8765", {"host": "127.0.0.1:8765"}, settings) is True
    assert (
        is_origin_allowed(
            "https://my-tuf.tail123.ts.net",
            {"host": "my-tuf.tail123.ts.net"},
            settings,
        )
        is True
    )
    assert (
        is_origin_allowed(
            "https://my-tuf.tail123.ts.net",
            {"host": "127.0.0.1:8765", "x-forwarded-host": "my-tuf.tail123.ts.net"},
            settings,
        )
        is True
    )
    assert (
        is_origin_allowed(
            "https://evil.example.com",
            {"host": "my-tuf.tail123.ts.net"},
            settings,
        )
        is False
    )
    assert (
        is_origin_allowed(
            "http://my-tuf.tail123.ts.net",
            {"host": "my-tuf.tail123.ts.net"},
            settings,
        )
        is False
    )


def test_unified_spa_serving_and_api_404_isolation(tmp_path: Path) -> None:
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<html><body>ZOR-SENTINEL-SPA</body></html>", encoding="utf-8")
    (dist / "assets" / "app.js").write_text("console.log('zor');", encoding="utf-8")
    (tmp_path / "outside.txt").write_text("SECRET_OUTSIDE_DIST", encoding="utf-8")

    settings = AppSettings(
        db_path=tmp_path / "db.sqlite",
        log_dir=tmp_path / "logs",
        frontend_dist_dir=dist,
        serve_frontend=True,
    )
    app = create_app(custom_settings=settings, start_pipeline=False)
    with TestClient(app) as client:
        r_root = client.get("/")
        assert r_root.status_code == 200
        assert "ZOR-SENTINEL-SPA" in r_root.text

        r_route = client.get("/processor")
        assert r_route.status_code == 200
        assert "ZOR-SENTINEL-SPA" in r_route.text

        r_asset = client.get("/assets/app.js")
        assert r_asset.status_code == 200
        assert "console.log('zor')" in r_asset.text

        r_missing_api = client.get("/api/v1/nonexistent-endpoint")
        assert r_missing_api.status_code == 404
        assert "application/json" in r_missing_api.headers.get("content-type", "")

        r_traversal = client.get("/..%2Foutside.txt")
        assert "SECRET_OUTSIDE_DIST" not in r_traversal.text


def test_query_history_stride_samples_full_range(tmp_path: Path) -> None:
    db_path = tmp_path / "history.sqlite"
    db = DatabaseService(db_path)
    db.connect_and_migrate()
    base = datetime(2026, 12, 14, 6, 0, 0, tzinfo=timezone.utc)
    base_epoch = int(base.timestamp())

    rows = []
    for i in range(150):
        bucket = base_epoch + i * 10
        ts = (base + timedelta(seconds=i * 10)).strftime("%Y-%m-%dT%H:%M:%SZ")
        rows.append((bucket, ts, 1, float(i + 1), float(i + 1)))

    with sqlite3.connect(db_path) as con:
        con.executemany(
            """
            INSERT INTO telemetry_10s (
                bucket_epoch, timestamp_utc, sample_count, cpu_util_avg, cpu_util_max
            ) VALUES (?, ?, ?, ?, ?)
            """,
            rows,
        )
        con.commit()

    resp = db.query_history(
        from_dt=base,
        to_dt=base + timedelta(seconds=1500),
        resolution="10s",
        limit=25,
    )
    assert resp.resolution_used == "10s"
    assert len(resp.points) <= 25
    assert len(resp.points) >= 10
    assert resp.points[0].cpu_util_avg == 1.0
    assert (resp.points[-1].cpu_util_avg or 0.0) >= 140.0
    db.close()
