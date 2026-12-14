"""SQLite WAL persistence, downsampling (1s ring + 10s/1m tables), retention, and CSV export."""

from __future__ import annotations

import csv
import io
import json
import sqlite3
import threading
import time
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Deque, Dict, List, Optional, Tuple

from app.core.time_utils import epoch_to_utc_str, format_utc, parse_utc
from app.models.api import (
    AlertItem,
    AuditLogItem,
    HistoryMetricAggregate,
    HistoryPoint,
    HistoryResponse,
    PaginationMeta,
    UserConfigurableSettings,
)
from app.models.telemetry import TelemetrySnapshot


@dataclass
class _BucketAccumulator:
    bucket_epoch: int
    bucket_size_sec: int
    sums: Dict[str, float] = field(default_factory=dict)
    counts: Dict[str, int] = field(default_factory=dict)
    maxes: Dict[str, float] = field(default_factory=dict)
    total_samples: int = 0

    def add(self, values: Dict[str, Optional[float]]) -> None:
        self.total_samples += 1
        for k, v in values.items():
            if v is None:
                continue
            self.sums[k] = self.sums.get(k, 0.0) + float(v)
            self.counts[k] = self.counts.get(k, 0) + 1
            if k not in self.maxes or float(v) > self.maxes[k]:
                self.maxes[k] = float(v)

    def _avg(self, key: str) -> Optional[float]:
        cnt = self.counts.get(key, 0)
        if cnt <= 0:
            return None
        return round(self.sums[key] / cnt, 2)

    def _max(self, key: str) -> Optional[float]:
        return round(self.maxes[key], 2) if key in self.maxes else None

    def to_row_tuple(self) -> tuple:
        ts_utc = epoch_to_utc_str(self.bucket_epoch) or format_utc()
        return (
            self.bucket_epoch,
            ts_utc,
            self.total_samples,
            self._avg("cpu_util"),
            self._max("cpu_util"),
            self._avg("cpu_temp"),
            self._max("cpu_temp"),
            self._avg("gpu_util"),
            self._avg("gpu_temp"),
            self._avg("mem_util"),
            self._avg("commit_util"),
            self._avg("disk_read"),
            self._avg("disk_write"),
            self._avg("net_up"),
            self._avg("net_down"),
            self._avg("battery_pct"),
        )


def _csv_safe(val: Any) -> Any:
    """Neutralize spreadsheet formula injection (=, +, -, @, tab, cr) in CSV strings."""
    if val is None:
        return ""
    if isinstance(val, str) and val and val[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + val
    return val


class DatabaseService:
    """Thread-safe SQLite WAL store for telemetry history, auth, alerts, settings, and audit logs."""

    def __init__(self, db_path: Path, ring_capacity: int = 900, default_retention_days: int = 30) -> None:
        self.db_path = db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._conn: Optional[sqlite3.Connection] = None
        self._ring_1s: Deque[Tuple[int, HistoryPoint]] = deque(maxlen=ring_capacity)
        self._default_retention_days = default_retention_days
        self._acc_10s: Optional[_BucketAccumulator] = None
        self._acc_1m: Optional[_BucketAccumulator] = None
        self._pending_10s_rows: List[tuple] = []
        self._pending_1m_rows: List[tuple] = []
        self._last_flush_mono: float = time.monotonic()

    def connect_and_migrate(self) -> None:
        with self._lock:
            if self._conn is not None:
                return
            conn = sqlite3.connect(str(self.db_path), check_same_thread=False, timeout=10.0)
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA journal_mode=WAL;")
            conn.execute("PRAGMA synchronous=NORMAL;")
            conn.execute("PRAGMA busy_timeout=5000;")
            conn.execute("PRAGMA foreign_keys=ON;")
            conn.execute("PRAGMA temp_store=MEMORY;")

            # Verify DB integrity cleanly on startup after possible unexpected power loss
            check = conn.execute("PRAGMA quick_check(1);").fetchone()
            if check and check[0] != "ok":
                raise RuntimeError(f"SQLite quick_check failed: {check[0]}")

            self._create_schema(conn)
            self._conn = conn

    @staticmethod
    def _create_schema(conn: sqlite3.Connection) -> None:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS schema_migrations (
                version INTEGER PRIMARY KEY,
                applied_at_utc TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                created_at_utc TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sessions (
                id TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                token_hash TEXT UNIQUE NOT NULL,
                csrf_token TEXT NOT NULL,
                created_at_utc TEXT NOT NULL,
                expires_at_utc TEXT NOT NULL,
                revoked INTEGER NOT NULL DEFAULT 0
            );
            CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash);

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL,
                updated_at_utc TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS audit_log (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp_utc TEXT NOT NULL,
                actor TEXT,
                client_ip TEXT,
                action TEXT NOT NULL,
                target TEXT,
                outcome TEXT NOT NULL,
                details_json TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit_log(timestamp_utc DESC, id DESC);

            CREATE TABLE IF NOT EXISTS alerts (
                id TEXT PRIMARY KEY,
                rule_id TEXT NOT NULL,
                title TEXT NOT NULL,
                severity TEXT NOT NULL,
                state TEXT NOT NULL,
                metric_name TEXT NOT NULL,
                current_value REAL,
                threshold_value REAL,
                unit TEXT,
                explanation TEXT NOT NULL,
                triggered_at_utc TEXT NOT NULL,
                last_seen_at_utc TEXT NOT NULL,
                acknowledged_at_utc TEXT,
                acknowledged_by TEXT,
                acknowledgement_note TEXT,
                resolved_at_utc TEXT
            );
            CREATE INDEX IF NOT EXISTS idx_alerts_state_ts ON alerts(state, triggered_at_utc DESC);

            CREATE TABLE IF NOT EXISTS telemetry_10s (
                bucket_epoch INTEGER PRIMARY KEY,
                timestamp_utc TEXT NOT NULL,
                sample_count INTEGER NOT NULL,
                cpu_util_avg REAL,
                cpu_util_max REAL,
                cpu_temp_avg REAL,
                cpu_temp_max REAL,
                gpu_util_avg REAL,
                gpu_temp_avg REAL,
                mem_util_avg REAL,
                commit_util_avg REAL,
                disk_read_bps_avg REAL,
                disk_write_bps_avg REAL,
                net_up_bps_avg REAL,
                net_down_bps_avg REAL,
                battery_percent_avg REAL
            );

            CREATE TABLE IF NOT EXISTS telemetry_1m (
                bucket_epoch INTEGER PRIMARY KEY,
                timestamp_utc TEXT NOT NULL,
                sample_count INTEGER NOT NULL,
                cpu_util_avg REAL,
                cpu_util_max REAL,
                cpu_temp_avg REAL,
                cpu_temp_max REAL,
                gpu_util_avg REAL,
                gpu_temp_avg REAL,
                mem_util_avg REAL,
                commit_util_avg REAL,
                disk_read_bps_avg REAL,
                disk_write_bps_avg REAL,
                net_up_bps_avg REAL,
                net_down_bps_avg REAL,
                battery_percent_avg REAL
            );
            """
        )
        conn.execute(
            "INSERT OR IGNORE INTO schema_migrations (version, applied_at_utc) VALUES (1, ?)",
            (format_utc(),),
        )
        conn.commit()

    def _require_conn(self) -> sqlite3.Connection:
        if self._conn is None:
            self.connect_and_migrate()
        assert self._conn is not None
        return self._conn

    def close(self) -> None:
        with self._lock:
            if self._conn is not None:
                try:
                    self.flush_pending_history(force_open_buckets=True)
                    self._conn.execute("PRAGMA wal_checkpoint(TRUNCATE);")
                    self._conn.close()
                except Exception:
                    pass
                self._conn = None

    # ------------------------------------------------------------------
    # Telemetry History Ingestion, Downsampling & Query
    # ------------------------------------------------------------------

    @staticmethod
    def _extract_metrics(snapshot: TelemetrySnapshot) -> Dict[str, Optional[float]]:
        active_gpus = [g for g in snapshot.gpus if g.status in ("ok", "partial")]
        gpu_util = max((g.utilization_gpu_percent for g in active_gpus if g.utilization_gpu_percent is not None), default=None)
        gpu_temp = max((g.temperature_c for g in active_gpus if g.temperature_c is not None), default=None)
        cpu_temp = (
            snapshot.cpu.temperature_package_c
            if snapshot.cpu.temperature_package_c is not None
            else snapshot.cpu.temperature_c
        )
        bat_pct = snapshot.battery.charge_percent if snapshot.battery.present else None
        return {
            "cpu_util": snapshot.cpu.utilization_total_percent,
            "cpu_temp": cpu_temp,
            "gpu_util": gpu_util,
            "gpu_temp": gpu_temp,
            "mem_util": snapshot.memory.physical_utilization_percent,
            "commit_util": snapshot.memory.commit_utilization_percent,
            "disk_read": snapshot.storage.total_read_bytes_per_sec,
            "disk_write": snapshot.storage.total_write_bytes_per_sec,
            "net_up": snapshot.network.total_upload_bytes_per_sec,
            "net_down": snapshot.network.total_download_bytes_per_sec,
            "battery_pct": bat_pct,
        }

    def ingest_snapshot(self, snapshot: TelemetrySnapshot) -> None:
        dt = parse_utc(snapshot.timestamp_utc)
        epoch_sec = int(dt.timestamp())
        vals = self._extract_metrics(snapshot)

        point_1s = HistoryPoint(
            timestamp_utc=snapshot.timestamp_utc,
            cpu_util_avg=vals["cpu_util"],
            cpu_util_max=vals["cpu_util"],
            cpu_temp_avg=vals["cpu_temp"],
            cpu_temp_max=vals["cpu_temp"],
            gpu_util_avg=vals["gpu_util"],
            gpu_temp_avg=vals["gpu_temp"],
            mem_util_avg=vals["mem_util"],
            commit_util_avg=vals["commit_util"],
            disk_read_bps_avg=vals["disk_read"],
            disk_write_bps_avg=vals["disk_write"],
            net_up_bps_avg=vals["net_up"],
            net_down_bps_avg=vals["net_down"],
            battery_percent_avg=vals["battery_pct"],
        )

        with self._lock:
            self._ring_1s.append((epoch_sec, point_1s))

            b10 = (epoch_sec // 10) * 10
            if self._acc_10s is None or self._acc_10s.bucket_epoch != b10:
                if self._acc_10s is not None and self._acc_10s.total_samples > 0:
                    self._pending_10s_rows.append(self._acc_10s.to_row_tuple())
                self._acc_10s = _BucketAccumulator(bucket_epoch=b10, bucket_size_sec=10)
            self._acc_10s.add(vals)

            b60 = (epoch_sec // 60) * 60
            if self._acc_1m is None or self._acc_1m.bucket_epoch != b60:
                if self._acc_1m is not None and self._acc_1m.total_samples > 0:
                    self._pending_1m_rows.append(self._acc_1m.to_row_tuple())
                self._acc_1m = _BucketAccumulator(bucket_epoch=b60, bucket_size_sec=60)
            self._acc_1m.add(vals)

            if self._pending_10s_rows or self._pending_1m_rows or (time.monotonic() - self._last_flush_mono) >= 10.0:
                self.flush_pending_history(force_open_buckets=False)

    def flush_pending_history(self, force_open_buckets: bool = False) -> None:
        with self._lock:
            if force_open_buckets:
                if self._acc_10s is not None and self._acc_10s.total_samples > 0:
                    self._pending_10s_rows.append(self._acc_10s.to_row_tuple())
                    self._acc_10s = None
                if self._acc_1m is not None and self._acc_1m.total_samples > 0:
                    self._pending_1m_rows.append(self._acc_1m.to_row_tuple())
                    self._acc_1m = None

            if not self._pending_10s_rows and not self._pending_1m_rows:
                return

            conn = self._require_conn()
            with conn:
                if self._pending_10s_rows:
                    conn.executemany(
                        """
                        INSERT OR REPLACE INTO telemetry_10s (
                            bucket_epoch, timestamp_utc, sample_count,
                            cpu_util_avg, cpu_util_max, cpu_temp_avg, cpu_temp_max,
                            gpu_util_avg, gpu_temp_avg, mem_util_avg, commit_util_avg,
                            disk_read_bps_avg, disk_write_bps_avg,
                            net_up_bps_avg, net_down_bps_avg, battery_percent_avg
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        self._pending_10s_rows,
                    )
                    self._pending_10s_rows.clear()
                if self._pending_1m_rows:
                    conn.executemany(
                        """
                        INSERT OR REPLACE INTO telemetry_1m (
                            bucket_epoch, timestamp_utc, sample_count,
                            cpu_util_avg, cpu_util_max, cpu_temp_avg, cpu_temp_max,
                            gpu_util_avg, gpu_temp_avg, mem_util_avg, commit_util_avg,
                            disk_read_bps_avg, disk_write_bps_avg,
                            net_up_bps_avg, net_down_bps_avg, battery_percent_avg
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        self._pending_1m_rows,
                    )
                    self._pending_1m_rows.clear()
            self._last_flush_mono = time.monotonic()

    def query_history(
        self,
        from_dt: datetime,
        to_dt: datetime,
        resolution: str = "auto",
        limit: int = 1000,
    ) -> HistoryResponse:
        from_epoch = int(from_dt.timestamp())
        to_epoch = int(to_dt.timestamp())
        span_sec = max(1, to_epoch - from_epoch)

        res_used = resolution
        if resolution == "auto":
            if span_sec <= 600 and len(self._ring_1s) > 0:
                res_used = "1s"
            elif span_sec <= 21_600:
                res_used = "10s"
            else:
                res_used = "1m"

        points: List[HistoryPoint] = []
        with self._lock:
            if res_used == "1s":
                points = [pt for ep, pt in self._ring_1s if from_epoch <= ep <= to_epoch][-limit:]
                if not points:
                    # Fall back to 10s SQLite if ring buffer has not covered the requested range yet
                    res_used = "10s"

            if res_used in ("10s", "1m"):
                table = "telemetry_10s" if res_used == "10s" else "telemetry_1m"
                conn = self._require_conn()
                rows = conn.execute(
                    f"""
                    SELECT timestamp_utc, cpu_util_avg, cpu_util_max, cpu_temp_avg, cpu_temp_max,
                           gpu_util_avg, gpu_temp_avg, mem_util_avg, commit_util_avg,
                           disk_read_bps_avg, disk_write_bps_avg, net_up_bps_avg, net_down_bps_avg,
                           battery_percent_avg
                    FROM {table}
                    WHERE bucket_epoch BETWEEN ? AND ?
                    ORDER BY bucket_epoch ASC
                    LIMIT 50000
                    """,
                    (from_epoch, to_epoch),
                ).fetchall()
                points = [HistoryPoint(**dict(r)) for r in rows]

                # Include in-progress bucket if it intersects [from_epoch, to_epoch]
                acc = self._acc_10s if res_used == "10s" else self._acc_1m
                if acc is not None and acc.total_samples > 0 and from_epoch <= acc.bucket_epoch <= to_epoch:
                    tup = acc.to_row_tuple()
                    if not points or points[-1].timestamp_utc != tup[1]:
                        points.append(
                            HistoryPoint(
                                timestamp_utc=tup[1],
                                cpu_util_avg=tup[3],
                                cpu_util_max=tup[4],
                                cpu_temp_avg=tup[5],
                                cpu_temp_max=tup[6],
                                gpu_util_avg=tup[7],
                                gpu_temp_avg=tup[8],
                                mem_util_avg=tup[9],
                                commit_util_avg=tup[10],
                                disk_read_bps_avg=tup[11],
                                disk_write_bps_avg=tup[12],
                                net_up_bps_avg=tup[13],
                                net_down_bps_avg=tup[14],
                                battery_percent_avg=tup[15],
                            )
                        )

                # Evenly downsample when matching points exceed requested limit so full range stays covered
                if len(points) > limit:
                    if limit <= 1:
                        points = points[-1:]
                    else:
                        step = (len(points) - 1) / (limit - 1)
                        points = [points[round(i * step)] for i in range(limit)]

        agg_specs = [
            ("cpu_util_percent", "cpu_util_avg", "%"),
            ("cpu_temp_c", "cpu_temp_avg", "°C"),
            ("gpu_util_percent", "gpu_util_avg", "%"),
            ("gpu_temp_c", "gpu_temp_avg", "°C"),
            ("mem_util_percent", "mem_util_avg", "%"),
            ("disk_read_bps", "disk_read_bps_avg", "B/s"),
            ("disk_write_bps", "disk_write_bps_avg", "B/s"),
            ("net_up_bps", "net_up_bps_avg", "B/s"),
            ("net_down_bps", "net_down_bps_avg", "B/s"),
        ]
        aggregates: Dict[str, HistoryMetricAggregate] = {}
        for out_key, attr, unit in agg_specs:
            vals = [(pt.timestamp_utc, getattr(pt, attr)) for pt in points if getattr(pt, attr) is not None]
            if not vals:
                aggregates[out_key] = HistoryMetricAggregate(unit=unit)
            else:
                nums = [float(v) for _, v in vals]
                peak_ts, peak_val = max(vals, key=lambda x: float(x[1]))
                aggregates[out_key] = HistoryMetricAggregate(
                    min=round(min(nums), 2),
                    max=round(float(peak_val), 2),
                    avg=round(sum(nums) / len(nums), 2),
                    latest=round(float(vals[-1][1]), 2),
                    peak_at_utc=peak_ts,
                    unit=unit,
                )

        settings = self.load_settings()
        return HistoryResponse(
            from_utc=format_utc(from_dt),
            to_utc=format_utc(to_dt),
            resolution_used=res_used,  # type: ignore[arg-type]
            point_count=len(points),
            retention_days=settings.retention_days,
            aggregates=aggregates,
            points=points,
        )

    def export_history_csv(self, from_dt: datetime, to_dt: datetime, resolution: str = "auto") -> str:
        hist = self.query_history(from_dt, to_dt, resolution=resolution, limit=5000)
        buf = io.StringIO()
        writer = csv.writer(buf, lineterminator="\n")
        headers = [
            "timestamp_utc",
            "cpu_util_avg",
            "cpu_util_max",
            "cpu_temp_avg",
            "cpu_temp_max",
            "gpu_util_avg",
            "gpu_temp_avg",
            "mem_util_avg",
            "commit_util_avg",
            "disk_read_bps_avg",
            "disk_write_bps_avg",
            "net_up_bps_avg",
            "net_down_bps_avg",
            "battery_percent_avg",
        ]
        writer.writerow(headers)
        for pt in hist.points:
            writer.writerow([_csv_safe(getattr(pt, h)) for h in headers])
        return buf.getvalue()

    def enforce_retention(self, retention_days: Optional[int] = None) -> Dict[str, int]:
        days = retention_days if retention_days is not None else self.load_settings().retention_days
        cutoff_epoch = int(time.time()) - (days * 86400)
        cutoff_utc = epoch_to_utc_str(cutoff_epoch) or format_utc()
        now_utc = format_utc()
        with self._lock:
            conn = self._require_conn()
            with conn:
                c1 = conn.execute("DELETE FROM telemetry_10s WHERE bucket_epoch < ?", (cutoff_epoch,)).rowcount
                c2 = conn.execute("DELETE FROM telemetry_1m WHERE bucket_epoch < ?", (cutoff_epoch,)).rowcount
                c3 = conn.execute("DELETE FROM sessions WHERE expires_at_utc < ? OR revoked = 1", (now_utc,)).rowcount
                c4 = conn.execute(
                    "DELETE FROM alerts WHERE state = 'resolved' AND resolved_at_utc < ?", (cutoff_utc,)
                ).rowcount
            conn.execute("PRAGMA wal_checkpoint(PASSIVE);")
            return {"deleted_10s": c1, "deleted_1m": c2, "deleted_sessions": c3, "deleted_alerts": c4}

    # ------------------------------------------------------------------
    # Users, Sessions, Settings, Alerts, Audit Log
    # ------------------------------------------------------------------

    def has_users(self) -> bool:
        with self._lock:
            row = self._require_conn().execute("SELECT COUNT(*) FROM users").fetchone()
            return bool(row and row[0] > 0)

    def create_user(self, username: str, password_hash: str) -> int:
        with self._lock:
            conn = self._require_conn()
            with conn:
                cur = conn.execute(
                    "INSERT INTO users (username, password_hash, created_at_utc) VALUES (?, ?, ?)",
                    (username, password_hash, format_utc()),
                )
                return int(cur.lastrowid)

    def get_user_by_username(self, username: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            row = self._require_conn().execute(
                "SELECT id, username, password_hash, created_at_utc FROM users WHERE username = ?",
                (username,),
            ).fetchone()
            return dict(row) if row else None

    def create_session(
        self, session_id: str, user_id: int, token_hash: str, csrf_token: str, expires_at_utc: str
    ) -> None:
        with self._lock:
            conn = self._require_conn()
            with conn:
                conn.execute(
                    """
                    INSERT INTO sessions (id, user_id, token_hash, csrf_token, created_at_utc, expires_at_utc, revoked)
                    VALUES (?, ?, ?, ?, ?, ?, 0)
                    """,
                    (session_id, user_id, token_hash, csrf_token, format_utc(), expires_at_utc),
                )

    def get_session_by_token_hash(self, token_hash: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            row = self._require_conn().execute(
                """
                SELECT s.id, s.user_id, s.token_hash, s.csrf_token, s.expires_at_utc, s.revoked, u.username
                FROM sessions s
                JOIN users u ON u.id = s.user_id
                WHERE s.token_hash = ?
                """,
                (token_hash,),
            ).fetchone()
            return dict(row) if row else None

    def revoke_session(self, session_id: str) -> None:
        with self._lock:
            conn = self._require_conn()
            with conn:
                conn.execute("UPDATE sessions SET revoked = 1 WHERE id = ?", (session_id,))

    def load_settings(self) -> UserConfigurableSettings:
        with self._lock:
            row = self._require_conn().execute(
                "SELECT value_json FROM settings WHERE key = 'app_settings'"
            ).fetchone()
            if not row:
                return UserConfigurableSettings(retention_days=self._default_retention_days)
            try:
                return UserConfigurableSettings.model_validate_json(row["value_json"])
            except Exception:
                return UserConfigurableSettings(retention_days=self._default_retention_days)

    def save_settings(self, cfg: UserConfigurableSettings) -> None:
        with self._lock:
            conn = self._require_conn()
            with conn:
                conn.execute(
                    """
                    INSERT INTO settings (key, value_json, updated_at_utc)
                    VALUES ('app_settings', ?, ?)
                    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at_utc = excluded.updated_at_utc
                    """,
                    (cfg.model_dump_json(), format_utc()),
                )

    def append_audit(
        self,
        action: str,
        outcome: str,
        actor: Optional[str] = None,
        client_ip: Optional[str] = None,
        target: Optional[str] = None,
        details: Optional[Dict[str, Any]] = None,
    ) -> int:
        with self._lock:
            conn = self._require_conn()
            with conn:
                cur = conn.execute(
                    """
                    INSERT INTO audit_log (timestamp_utc, actor, client_ip, action, target, outcome, details_json)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        format_utc(),
                        actor,
                        client_ip,
                        action,
                        target,
                        outcome,
                        json.dumps(details or {}, separators=(",", ":")),
                    ),
                )
                return int(cur.lastrowid)

    def query_audit(
        self,
        page: int = 1,
        page_size: int = 50,
        action: Optional[str] = None,
        outcome: Optional[str] = None,
    ) -> Tuple[List[AuditLogItem], PaginationMeta]:
        clauses: List[str] = []
        params: List[Any] = []
        if action:
            clauses.append("action = ?")
            params.append(action)
        if outcome and outcome != "all":
            clauses.append("outcome = ?")
            params.append(outcome)

        where_sql = ("WHERE " + " AND ".join(clauses)) if clauses else ""
        offset = (page - 1) * page_size

        with self._lock:
            conn = self._require_conn()
            total = int(conn.execute(f"SELECT COUNT(*) FROM audit_log {where_sql}", params).fetchone()[0])
            rows = conn.execute(
                f"""
                SELECT id, timestamp_utc, actor, client_ip, action, target, outcome, details_json
                FROM audit_log {where_sql}
                ORDER BY id DESC
                LIMIT ? OFFSET ?
                """,
                [*params, page_size, offset],
            ).fetchall()

        items = [
            AuditLogItem(
                id=int(r["id"]),
                timestamp_utc=r["timestamp_utc"],
                actor=r["actor"],
                client_ip=r["client_ip"],
                action=r["action"],
                target=r["target"],
                outcome=r["outcome"],
                details=json.loads(r["details_json"] or "{}"),
            )
            for r in rows
        ]
        total_pages = max(1, (total + page_size - 1) // page_size)
        return items, PaginationMeta(
            page=page,
            page_size=page_size,
            total_items=total,
            total_pages=total_pages,
            has_next=page < total_pages,
            has_prev=page > 1,
        )

    def upsert_alert(self, alert: AlertItem) -> None:
        with self._lock:
            conn = self._require_conn()
            with conn:
                conn.execute(
                    """
                    INSERT INTO alerts (
                        id, rule_id, title, severity, state, metric_name, current_value,
                        threshold_value, unit, explanation, triggered_at_utc, last_seen_at_utc,
                        acknowledged_at_utc, acknowledged_by, acknowledgement_note, resolved_at_utc
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        severity = excluded.severity,
                        state = excluded.state,
                        current_value = excluded.current_value,
                        threshold_value = excluded.threshold_value,
                        explanation = excluded.explanation,
                        last_seen_at_utc = excluded.last_seen_at_utc,
                        acknowledged_at_utc = excluded.acknowledged_at_utc,
                        acknowledged_by = excluded.acknowledged_by,
                        acknowledgement_note = excluded.acknowledgement_note,
                        resolved_at_utc = excluded.resolved_at_utc
                    """,
                    (
                        alert.id,
                        alert.rule_id,
                        alert.title,
                        alert.severity,
                        alert.state,
                        alert.metric_name,
                        alert.current_value,
                        alert.threshold_value,
                        alert.unit,
                        alert.explanation,
                        alert.triggered_at_utc,
                        alert.last_seen_at_utc,
                        alert.acknowledged_at_utc,
                        alert.acknowledged_by,
                        alert.acknowledgement_note,
                        alert.resolved_at_utc,
                    ),
                )

    def load_open_alerts(self) -> List[AlertItem]:
        with self._lock:
            rows = self._require_conn().execute(
                "SELECT * FROM alerts WHERE state IN ('active', 'acknowledged')"
            ).fetchall()
            return [AlertItem(**dict(r)) for r in rows]

    def query_alerts(
        self,
        state: str = "all",
        severity: str = "all",
        page: int = 1,
        page_size: int = 50,
    ) -> Tuple[List[AlertItem], PaginationMeta]:
        clauses: List[str] = []
        params: List[Any] = []
        if state != "all":
            clauses.append("state = ?")
            params.append(state)
        if severity != "all":
            clauses.append("severity = ?")
            params.append(severity)

        where_sql = ("WHERE " + " AND ".join(clauses)) if clauses else ""
        offset = (page - 1) * page_size
        with self._lock:
            conn = self._require_conn()
            total = int(conn.execute(f"SELECT COUNT(*) FROM alerts {where_sql}", params).fetchone()[0])
            rows = conn.execute(
                f"""
                SELECT * FROM alerts {where_sql}
                ORDER BY triggered_at_utc DESC
                LIMIT ? OFFSET ?
                """,
                [*params, page_size, offset],
            ).fetchall()
        total_pages = max(1, (total + page_size - 1) // page_size)
        return [AlertItem(**dict(r)) for r in rows], PaginationMeta(
            page=page,
            page_size=page_size,
            total_items=total,
            total_pages=total_pages,
            has_next=page < total_pages,
            has_prev=page > 1,
        )
