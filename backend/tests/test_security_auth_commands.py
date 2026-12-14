"""Security, auth, rate limiting, CSRF, PID identity verification, command replay, and safe termination tests."""

from __future__ import annotations

import subprocess
import sys
import time

import psutil
from fastapi.testclient import TestClient

from app.config import AppSettings
from app.main import create_app


def _setup_and_get_client(settings: AppSettings) -> tuple[TestClient, str, str]:
    app = create_app(custom_settings=settings, start_pipeline=False)
    client = TestClient(app)
    client.__enter__()
    res = client.post("/api/v1/auth/setup", json={"username": "admin", "password": "StrongPassword!123"})
    assert res.status_code == 201
    data = res.json()
    return client, data["access_token"], data["csrf_token"]


def test_auth_csrf_rate_limit_origin_and_payload_limits(isolated_settings: AppSettings) -> None:
    app = create_app(custom_settings=isolated_settings, start_pipeline=False)
    with TestClient(app) as client:
        # Unauthenticated metrics blocked with 403 AUTH_NOT_INITIALIZED before setup
        r0 = client.get("/api/v1/metrics")
        assert r0.status_code == 403
        assert r0.json()["error"]["code"] == "AUTH_NOT_INITIALIZED"

        # Initial setup succeeds once
        r1 = client.post("/api/v1/auth/setup", json={"username": "admin", "password": "StrongPassword!123"})
        assert r1.status_code == 201
        csrf = r1.json()["csrf_token"]
        token = r1.json()["access_token"]

        # Duplicate setup rejected
        r_dup = client.post("/api/v1/auth/setup", json={"username": "admin2", "password": "StrongPassword!123"})
        assert r_dup.status_code == 403
        assert r_dup.json()["error"]["code"] == "SETUP_FORBIDDEN"

        # Cookie mutation without X-CSRF-Token rejected
        r_csrf_fail = client.patch("/api/v1/settings", json={"retention_days": 14})
        assert r_csrf_fail.status_code == 403
        assert r_csrf_fail.json()["error"]["code"] == "CSRF_INVALID"

        # Cookie mutation with valid X-CSRF-Token succeeds
        r_csrf_ok = client.patch(
            "/api/v1/settings",
            json={"retention_days": 14},
            headers={"X-CSRF-Token": csrf},
        )
        assert r_csrf_ok.status_code == 200
        assert r_csrf_ok.json()["settings"]["retention_days"] == 14

        # Forbidden Origin rejected
        r_orig = client.patch(
            "/api/v1/settings",
            json={"retention_days": 15},
            headers={"Origin": "https://evil.example.com", "Authorization": f"Bearer {token}"},
        )
        assert r_orig.status_code == 403
        assert r_orig.json()["error"]["code"] == "ORIGIN_FORBIDDEN"

        # Same-host HTTPS Tailscale Serve Origin allowed; cross-host still rejected
        r_ts_bad = client.patch(
            "/api/v1/settings",
            json={"retention_days": 15},
            headers={
                "Origin": "https://evil.example.com",
                "Host": "zor-pc.tailnet.ts.net",
                "Authorization": f"Bearer {token}",
            },
        )
        assert r_ts_bad.status_code == 403

        r_ts_ok = client.patch(
            "/api/v1/settings",
            json={"retention_days": 15},
            headers={
                "Origin": "https://zor-pc.tailnet.ts.net",
                "Host": "zor-pc.tailnet.ts.net",
                "Authorization": f"Bearer {token}",
            },
        )
        assert r_ts_ok.status_code == 200

        # Oversized payload rejected with 413 PAYLOAD_TOO_LARGE
        oversized = '{"note":"' + ("x" * (isolated_settings.max_request_body_bytes + 64)) + '"}'
        r_big = client.patch(
            "/api/v1/settings",
            content=oversized,
            headers={"Content-Type": "application/json", "Authorization": f"Bearer {token}"},
        )
        assert r_big.status_code == 413
        assert r_big.json()["error"]["code"] == "PAYLOAD_TOO_LARGE"

        # Logout revokes session
        r_out = client.post("/api/v1/auth/logout", headers={"Authorization": f"Bearer {token}"})
        assert r_out.status_code == 200
        r_after = client.get("/api/v1/system", headers={"Authorization": f"Bearer {token}"})
        assert r_after.status_code == 401

        # Rate limiting on bad logins
        for _ in range(4):
            r_bad = client.post("/api/v1/auth/login", json={"username": "admin", "password": "WrongPassword"})
            assert r_bad.status_code == 401
        r_rl = client.post("/api/v1/auth/login", json={"username": "admin", "password": "WrongPassword"})
        assert r_rl.status_code == 429
        assert r_rl.json()["error"]["code"] == "RATE_LIMITED"


def test_process_identity_protected_guard_termination_and_command_replay(isolated_settings: AppSettings) -> None:
    client, token, _ = _setup_and_get_client(isolated_settings)
    headers = {"Authorization": f"Bearer {token}"}
    try:
        # Critical system process (PID 4 System) cannot even receive a termination challenge
        r_prot = client.post(
            "/api/v1/commands/challenge",
            json={"action": "process_terminate", "target": {"pid": 4, "expected_create_time": psutil.Process(4).create_time()}},
            headers=headers,
        )
        assert r_prot.status_code == 403
        assert r_prot.json()["error"]["code"] == "PROTECTED_PROCESS"

        # Spawn safe disposable child process
        child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"])
        try:
            ctime = psutil.Process(child.pid).create_time()

            # Wrong create_time triggers PID_REUSE_MISMATCH
            r_mismatch = client.post(
                "/api/v1/commands/challenge",
                json={"action": "process_terminate", "target": {"pid": child.pid, "expected_create_time": ctime - 500.0}},
                headers=headers,
            )
            assert r_mismatch.status_code == 409
            assert r_mismatch.json()["error"]["code"] == "PID_REUSE_MISMATCH"

            # Valid challenge
            r_ch = client.post(
                "/api/v1/commands/challenge",
                json={"action": "process_terminate", "target": {"pid": child.pid, "expected_create_time": ctime}},
                headers=headers,
            )
            assert r_ch.status_code == 200
            cmd_token = r_ch.json()["confirmation_token"]

            # Execute confirmed termination
            r_term = client.post(
                f"/api/v1/processes/{child.pid}/terminate",
                json={
                    "confirm": True,
                    "confirmation_token": cmd_token,
                    "expected_create_time": ctime,
                    "force": False,
                    "reason": "Automated safety test",
                },
                headers=headers,
            )
            assert r_term.status_code == 200
            assert r_term.json()["verified_exited"] is True
            assert child.wait(timeout=2) is not None

            # Replay same confirmation_token -> rejected
            r_replay = client.post(
                f"/api/v1/processes/{child.pid}/terminate",
                json={
                    "confirm": True,
                    "confirmation_token": cmd_token,
                    "expected_create_time": ctime,
                },
                headers=headers,
            )
            assert r_replay.status_code == 409
            assert r_replay.json()["error"]["code"] == "CONFIRMATION_INVALID_OR_EXPIRED"
        finally:
            if child.poll() is None:
                child.kill()

        # Test power command challenge + target delay binding + dry-run safe execution (NEVER real shutdown!)
        r_pwr_ch = client.post(
            "/api/v1/commands/challenge",
            json={"action": "system_restart", "target": {"delay_seconds": 15}},
            headers=headers,
        )
        assert r_pwr_ch.status_code == 200
        pwr_token = r_pwr_ch.json()["confirmation_token"]

        # Tampering delay_seconds from challenged 15 -> 0 is rejected cleanly
        r_pwr_bad = client.post(
            "/api/v1/system/restart",
            json={"confirm": True, "confirmation_token": pwr_token, "delay_seconds": 0, "reason": "Tampered"},
            headers=headers,
        )
        assert r_pwr_bad.status_code == 409
        assert r_pwr_bad.json()["error"]["code"] == "CONFIRMATION_INVALID_OR_EXPIRED"

        r_pwr = client.post(
            "/api/v1/system/restart",
            json={"confirm": True, "confirmation_token": pwr_token, "delay_seconds": 15, "reason": "Safe test"},
            headers=headers,
        )
        assert r_pwr.status_code == 202
        assert r_pwr.json()["status"] == "scheduled"

        # Audit log recorded all actions
        r_audit = client.get("/api/v1/audit?page_size=20", headers=headers)
        assert r_audit.status_code == 200
        actions = [item["action"] for item in r_audit.json()["items"]]
        assert "process.terminate" in actions
        assert "system.restart" in actions
    finally:
        client.__exit__(None, None, None)
