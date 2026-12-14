"""End-to-end REST API and WebSocket streaming integration tests against real Windows hardware."""

from __future__ import annotations

import json
from pathlib import Path

import jsonschema
from fastapi.testclient import TestClient

from app.config import AppSettings
from app.main import create_app


def test_full_api_and_websocket_flow(isolated_settings: AppSettings, project_root: Path) -> None:
    app = create_app(custom_settings=isolated_settings, start_pipeline=True)
    schema = json.loads((project_root / "shared" / "telemetry.schema.json").read_text(encoding="utf-8"))

    with TestClient(app) as client:
        # 1. Health endpoint accessible unauthenticated
        h = client.get("/api/v1/health")
        assert h.status_code == 200
        assert h.json()["collectors_ready"] is True

        # 2. Setup user
        setup = client.post("/api/v1/auth/setup", json={"username": "operator", "password": "OperatorPassword!9"})
        assert setup.status_code == 201
        token = setup.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        # 3. Validate /metrics against telemetry.schema.json
        m = client.get("/api/v1/metrics", headers=headers)
        assert m.status_code == 200
        jsonschema.validate(instance=m.json(), schema=schema)

        # 4. System & Capabilities & Domain REST endpoints
        sys_res = client.get("/api/v1/system", headers=headers)
        assert sys_res.status_code == 200
        assert sys_res.json()["cpu"]["logical_cores"] >= 1

        cap_res = client.get("/api/v1/capabilities", headers=headers)
        assert cap_res.status_code == 200
        assert cap_res.json()["features"]["cpu_monitoring"]["supported"] is True

        assert client.get("/api/v1/storage", headers=headers).status_code == 200
        net_res = client.get("/api/v1/network?page_size=10", headers=headers)
        assert net_res.status_code == 200
        assert "connections" in net_res.json()
        assert client.get("/api/v1/battery", headers=headers).status_code == 200

        proc_res = client.get("/api/v1/processes?page=1&page_size=20&sort_by=cpu_percent", headers=headers)
        assert proc_res.status_code == 200
        assert proc_res.json()["summary"]["total_processes"] > 10

        svc_res = client.get("/api/v1/services?page=1&page_size=10", headers=headers)
        assert svc_res.status_code == 200
        assert svc_res.json()["summary"]["total"] > 20

        st_res = client.get("/api/v1/startup", headers=headers)
        assert st_res.status_code == 200

        hist_res = client.get("/api/v1/history", headers=headers)
        assert hist_res.status_code == 200
        assert hist_res.json()["point_count"] >= 1

        csv_res = client.get("/api/v1/history/export", headers=headers)
        assert csv_res.status_code == 200
        assert "text/csv" in csv_res.headers["content-type"]

        assert client.get("/api/v1/alerts", headers=headers).status_code == 200
        r_ack_404 = client.post("/api/v1/alerts/al_nonexistent/acknowledge", json={"note": "check"}, headers=headers)
        assert r_ack_404.status_code == 404
        assert r_ack_404.json()["error"]["code"] == "NOT_FOUND"

        r_settings = client.get("/api/v1/settings", headers=headers)
        assert r_settings.status_code == 200
        assert "alert_rules" in r_settings.json()["settings"]

        # Inverted history timestamps return 422 VALIDATION_ERROR
        r_bad_hist = client.get(
            "/api/v1/history?from=2026-12-15T00:00:00Z&to=2026-12-14T00:00:00Z",
            headers=headers,
        )
        assert r_bad_hist.status_code == 422
        assert r_bad_hist.json()["error"]["code"] == "VALIDATION_ERROR"

        # 5. Unauthenticated WS (no session cookie / invalid first-frame token) rejected cleanly with 4401
        saved_cookies = dict(client.cookies)
        client.cookies.clear()
        with client.websocket_connect("/ws/v1/telemetry") as ws_unauth:
            ws_unauth.send_json({"type": "auth", "token": "invalid-token"})
            err_msg = ws_unauth.receive_json()
            assert err_msg["type"] == "error"
            assert err_msg["code"] == "AUTH_REQUIRED"

        # 6. WS ticket auth + welcome + live telemetry + subscribe + ping/pong
        t_res = client.post("/api/v1/auth/ws-ticket", headers=headers)
        assert t_res.status_code == 200
        ws_ticket = t_res.json()["ticket"]

        with client.websocket_connect(f"/ws/v1/telemetry?ticket={ws_ticket}") as ws:
            welcome = ws.receive_json()
            assert welcome["type"] == "welcome"
            frame = ws.receive_json()
            assert frame["type"] == "telemetry"
            jsonschema.validate(instance=frame["data"], schema=schema)

            ws.send_json({"type": "subscribe", "channels": ["telemetry", "alerts"]})
            ws.send_json({"type": "ping", "client_timestamp_ms": 123456})
            # Receive until both subscribed ack & pong arrive cleanly
            got_pong = False
            got_sub = False
            for _ in range(8):
                reply = ws.receive_json()
                if reply["type"] == "subscribed":
                    assert reply["channels"] == ["alerts", "telemetry"]
                    got_sub = True
                elif reply["type"] == "pong":
                    assert reply["client_timestamp_ms"] == 123456
                    got_pong = True
                if got_pong and got_sub:
                    break
            assert got_pong and got_sub

        # 7. WS cookie auth + reconnect works seamlessly without query ticket
        client.cookies.update(saved_cookies)
        with client.websocket_connect("/ws/v1/telemetry") as ws_cookie:
            w2 = ws_cookie.receive_json()
            assert w2["type"] == "welcome"
