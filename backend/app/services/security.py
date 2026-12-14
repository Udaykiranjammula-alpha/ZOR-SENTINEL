"""Authentication, Argon2id hashing, session/CSRF management, rate limiting, command challenges, and audit logging."""

from __future__ import annotations

import hashlib
import hmac
import secrets
import threading
import time
from collections import deque
from dataclasses import dataclass
from datetime import timedelta
from typing import Any, Deque, Dict, Optional, Tuple

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

from app.core.time_utils import format_utc, parse_utc, utc_now
from app.services.database import DatabaseService


@dataclass
class AuthenticatedSession:
    session_id: str
    user_id: int
    username: str
    csrf_token: str
    expires_at_utc: str
    auth_mode: str  # "cookie" | "bearer" | "ws_ticket"


@dataclass
class _CommandChallenge:
    token: str
    session_id: str
    action: str
    target: Dict[str, Any]
    expires_mono: float
    expires_at_utc: str


@dataclass
class _WsTicket:
    ticket: str
    session: AuthenticatedSession
    expires_mono: float


class SecurityService:
    """Manages local-first authentication, rate limiting, replay protection, and audit trails."""

    def __init__(
        self,
        db: DatabaseService,
        session_ttl_hours: int = 12,
        command_ttl_seconds: int = 60,
        rate_limit_attempts: int = 8,
        rate_limit_window_seconds: int = 300,
    ) -> None:
        self._db = db
        self._hasher = PasswordHasher()
        self._session_ttl_hours = session_ttl_hours
        self._command_ttl_seconds = command_ttl_seconds
        self._rate_limit_attempts = rate_limit_attempts
        self._rate_limit_window = rate_limit_window_seconds
        self._lock = threading.Lock()
        self._failed_logins: Dict[str, Deque[float]] = {}
        self._challenges: Dict[str, _CommandChallenge] = {}
        self._ws_tickets: Dict[str, _WsTicket] = {}

    @staticmethod
    def _hash_token(raw_token: str) -> str:
        return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()

    @staticmethod
    def is_loopback_ip(ip: Optional[str]) -> bool:
        if not ip:
            return False
        cleaned = ip.strip().lower()
        return cleaned in ("127.0.0.1", "::1", "::ffff:127.0.0.1", "localhost", "testclient")

    def is_initialized(self) -> bool:
        return self._db.has_users()

    def check_login_rate_limit(self, key: str) -> Tuple[bool, int]:
        """Return (allowed, retry_after_seconds)."""
        now = time.monotonic()
        with self._lock:
            dq = self._failed_logins.get(key)
            if not dq:
                return True, 0
            while dq and (now - dq[0]) > self._rate_limit_window:
                dq.popleft()
            if len(dq) >= self._rate_limit_attempts:
                retry_after = max(1, int(self._rate_limit_window - (now - dq[0])))
                return False, retry_after
            return True, 0

    def record_login_failure(self, key: str) -> None:
        now = time.monotonic()
        with self._lock:
            if len(self._failed_logins) > 256:
                stale_keys = [
                    k for k, q in self._failed_logins.items() if not q or (now - q[-1]) > self._rate_limit_window
                ]
                for sk in stale_keys:
                    self._failed_logins.pop(sk, None)
            dq = self._failed_logins.setdefault(key, deque())
            dq.append(now)

    def clear_login_failures(self, key: str) -> None:
        with self._lock:
            self._failed_logins.pop(key, None)

    def setup_initial_user(self, username: str, password: str, client_ip: Optional[str]) -> Tuple[str, AuthenticatedSession]:
        if self._db.has_users():
            raise PermissionError("SETUP_ALREADY_COMPLETED")
        pw_hash = self._hasher.hash(password)
        user_id = self._db.create_user(username, pw_hash)
        token, sess = self._issue_session(user_id, username)
        self._db.append_audit(
            action="auth.setup",
            outcome="success",
            actor=username,
            client_ip=client_ip,
            target=username,
            details={"initial_account": True},
        )
        return token, sess

    def authenticate_credentials(
        self, username: str, password: str, client_ip: Optional[str]
    ) -> Optional[Tuple[str, AuthenticatedSession]]:
        user = self._db.get_user_by_username(username)
        if not user:
            # Dummy verify to mitigate user-enumeration timing side channel
            try:
                self._hasher.verify(
                    "$argon2id$v=19$m=65536,t=3,p=4$c29tZXNhbHR2YWx1ZQ$aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
                    password,
                )
            except Exception:
                pass
            self._db.append_audit(
                action="auth.login",
                outcome="denied",
                actor=username,
                client_ip=client_ip,
                details={"reason": "invalid_credentials"},
            )
            return None

        try:
            self._hasher.verify(user["password_hash"], password)
        except (VerifyMismatchError, VerificationError, InvalidHashError):
            self._db.append_audit(
                action="auth.login",
                outcome="denied",
                actor=username,
                client_ip=client_ip,
                details={"reason": "invalid_credentials"},
            )
            return None

        token, sess = self._issue_session(int(user["id"]), str(user["username"]))
        self._db.append_audit(
            action="auth.login",
            outcome="success",
            actor=sess.username,
            client_ip=client_ip,
            details={"session_id": sess.session_id},
        )
        return token, sess

    def _issue_session(self, user_id: int, username: str) -> Tuple[str, AuthenticatedSession]:
        raw_token = secrets.token_urlsafe(32)
        csrf_token = secrets.token_urlsafe(24)
        session_id = f"ses_{secrets.token_hex(12)}"
        expires_at = format_utc(utc_now() + timedelta(hours=self._session_ttl_hours))
        self._db.create_session(
            session_id=session_id,
            user_id=user_id,
            token_hash=self._hash_token(raw_token),
            csrf_token=csrf_token,
            expires_at_utc=expires_at,
        )
        return raw_token, AuthenticatedSession(
            session_id=session_id,
            user_id=user_id,
            username=username,
            csrf_token=csrf_token,
            expires_at_utc=expires_at,
            auth_mode="bearer",
        )

    def validate_session_token(self, raw_token: Optional[str], auth_mode: str = "bearer") -> Optional[AuthenticatedSession]:
        if not raw_token:
            return None
        row = self._db.get_session_by_token_hash(self._hash_token(raw_token))
        if not row or int(row["revoked"]) != 0:
            return None
        try:
            exp = parse_utc(str(row["expires_at_utc"]))
        except Exception:
            return None
        if utc_now() >= exp:
            self._db.revoke_session(str(row["id"]))
            return None
        return AuthenticatedSession(
            session_id=str(row["id"]),
            user_id=int(row["user_id"]),
            username=str(row["username"]),
            csrf_token=str(row["csrf_token"]),
            expires_at_utc=str(row["expires_at_utc"]),
            auth_mode=auth_mode,
        )

    @staticmethod
    def verify_csrf(session: AuthenticatedSession, provided_csrf: Optional[str]) -> bool:
        if not provided_csrf:
            return False
        return hmac.compare_digest(session.csrf_token, provided_csrf)

    def logout(self, session: AuthenticatedSession, client_ip: Optional[str]) -> None:
        self._db.revoke_session(session.session_id)
        self._db.append_audit(
            action="auth.logout",
            outcome="success",
            actor=session.username,
            client_ip=client_ip,
            details={"session_id": session.session_id},
        )

    def issue_ws_ticket(self, session: AuthenticatedSession) -> Tuple[str, str]:
        now = time.monotonic()
        ticket = f"wst_{secrets.token_urlsafe(24)}"
        exp_utc = format_utc(utc_now() + timedelta(seconds=30))
        with self._lock:
            self._purge_expired_locked(now)
            self._ws_tickets[ticket] = _WsTicket(ticket=ticket, session=session, expires_mono=now + 30.0)
        return ticket, exp_utc

    def consume_ws_ticket(self, ticket: Optional[str]) -> Optional[AuthenticatedSession]:
        if not ticket:
            return None
        now = time.monotonic()
        with self._lock:
            self._purge_expired_locked(now)
            entry = self._ws_tickets.pop(ticket, None)
            if entry is None or now > entry.expires_mono:
                return None
            return AuthenticatedSession(
                session_id=entry.session.session_id,
                user_id=entry.session.user_id,
                username=entry.session.username,
                csrf_token=entry.session.csrf_token,
                expires_at_utc=entry.session.expires_at_utc,
                auth_mode="ws_ticket",
            )

    def issue_command_challenge(
        self, session: AuthenticatedSession, action: str, target: Dict[str, Any]
    ) -> Tuple[str, str]:
        now = time.monotonic()
        token = f"cmd_{secrets.token_urlsafe(24)}"
        exp_utc = format_utc(utc_now() + timedelta(seconds=self._command_ttl_seconds))
        with self._lock:
            self._purge_expired_locked(now)
            self._challenges[token] = _CommandChallenge(
                token=token,
                session_id=session.session_id,
                action=action,
                target=dict(target),
                expires_mono=now + self._command_ttl_seconds,
                expires_at_utc=exp_utc,
            )
        return token, exp_utc

    def consume_command_challenge(
        self,
        token: str,
        session: AuthenticatedSession,
        expected_action: str,
        expected_pid: Optional[int] = None,
        expected_create_time: Optional[float] = None,
        expected_delay_seconds: Optional[int] = None,
    ) -> Tuple[bool, str]:
        now = time.monotonic()
        with self._lock:
            self._purge_expired_locked(now)
            ch = self._challenges.get(token)
            if ch is None:
                return False, "CONFIRMATION_INVALID_OR_EXPIRED"
            if ch.session_id != session.session_id or ch.action != expected_action:
                return False, "CONFIRMATION_INVALID_OR_EXPIRED"
            if expected_pid is not None and ch.target.get("pid") != expected_pid:
                return False, "CONFIRMATION_INVALID_OR_EXPIRED"
            if expected_create_time is not None:
                ch_ct = ch.target.get("expected_create_time")
                if ch_ct is None or abs(float(ch_ct) - float(expected_create_time)) > 0.05:
                    return False, "CONFIRMATION_INVALID_OR_EXPIRED"
            if expected_delay_seconds is not None:
                ch_delay = ch.target.get("delay_seconds")
                if ch_delay is not None and int(ch_delay) != int(expected_delay_seconds):
                    return False, "CONFIRMATION_INVALID_OR_EXPIRED"
            # Consume atomically for single-use replay protection
            self._challenges.pop(token, None)
            if now > ch.expires_mono:
                return False, "CONFIRMATION_INVALID_OR_EXPIRED"
            return True, "OK"

    def _purge_expired_locked(self, now: float) -> None:
        for k in [k for k, v in self._challenges.items() if now > v.expires_mono]:
            self._challenges.pop(k, None)
        for k in [k for k, v in self._ws_tickets.items() if now > v.expires_mono]:
            self._ws_tickets.pop(k, None)
