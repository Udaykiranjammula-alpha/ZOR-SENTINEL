"""Centralized asynchronous telemetry pipeline with shared snapshots, bounded queues, and suspend/resume handling."""

from __future__ import annotations

import asyncio
import logging
import platform
import socket
import time
from typing import Any, Dict, List, Optional, Set

from app.collectors.battery import BatteryCollector
from app.collectors.cpu import CpuCollector
from app.collectors.gpu import GpuCollector
from app.collectors.inventory import InventoryProvider
from app.collectors.memory import MemoryCollector
from app.collectors.network import NetworkCollector
from app.collectors.processes import ProcessCollector
from app.collectors.storage import StorageCollector
from app.collectors.thermals import ThermalsCollector
from app.config import AppSettings
from app.core.time_utils import format_utc
from app.core.win32_pdh import get_pdh_manager
from app.models.api import UserConfigurableSettings
from app.models.telemetry import (
    AlertsSummary,
    BatteryTelemetry,
    CpuSources,
    CpuTelemetry,
    HostSummary,
    MemoryTelemetry,
    NetworkTelemetry,
    StorageTelemetry,
    TelemetrySnapshot,
    ThermalsSummary,
    ThermalsTelemetry,
)
from app.services.database import DatabaseService
from app.services.diagnostics import DiagnosticsEngine

logger = logging.getLogger(__name__)


class TelemetryPipeline:
    """Orchestrates shared hardware polling loops and broadcasts snapshots to WebSocket subscribers."""

    def __init__(self, settings: AppSettings, db: DatabaseService, diagnostics: DiagnosticsEngine) -> None:
        self.settings = settings
        self.db = db
        self.diagnostics = diagnostics
        self.started_mono = time.monotonic()

        self.gpu_collector = GpuCollector(sample_interval_ms=settings.fast_interval_ms)
        self.thermals_collector = ThermalsCollector(
            bridge_exe_path=settings.bridge_exe_path,
            sample_interval_ms=settings.thermals_interval_ms,
            skip_gpu_provider=lambda: self.gpu_collector.has_sleeping_gpu,
        )
        self.gpu_collector._gpu_hint_provider = self.thermals_collector.get_gpu_hints
        self.cpu_collector = CpuCollector(
            sample_interval_ms=settings.fast_interval_ms,
            thermal_hint_provider=self.thermals_collector.get_cpu_hints,
        )
        self.memory_collector = MemoryCollector(sample_interval_ms=settings.fast_interval_ms)
        self.storage_collector = StorageCollector(
            sample_interval_ms=settings.fast_interval_ms,
            thermal_hint_provider=self.thermals_collector.get_storage_hints,
        )
        self.network_collector = NetworkCollector(sample_interval_ms=settings.fast_interval_ms)
        self.battery_collector = BatteryCollector(sample_interval_ms=settings.battery_interval_ms)
        self.process_collector = ProcessCollector(sample_interval_ms=settings.processes_interval_ms)
        self.inventory = InventoryProvider()

        self._hostname = socket.gethostname()
        self._os_label = f"{platform.system()} {platform.release()}".strip()
        self._sequence = 0
        self._latest_snapshot: Optional[TelemetrySnapshot] = None
        self._collectors_ready = False
        self._running = False
        self._tasks: List[asyncio.Task[Any]] = []
        self._subscribers: Set[asyncio.Queue[Dict[str, Any]]] = set()
        self._sub_lock = asyncio.Lock()

        # Configurable runtime intervals loaded from SQLite settings
        self._user_settings: UserConfigurableSettings = self.db.load_settings()

    @property
    def collectors_ready(self) -> bool:
        return self._collectors_ready

    @property
    def current_sequence(self) -> int:
        return self._sequence

    def get_user_settings(self) -> UserConfigurableSettings:
        return self._user_settings

    def update_user_settings(self, new_cfg: UserConfigurableSettings) -> None:
        self._user_settings = new_cfg
        self.db.save_settings(new_cfg)
        self.cpu_collector.sample_interval_ms = new_cfg.fast_interval_ms
        self.memory_collector.sample_interval_ms = new_cfg.fast_interval_ms
        self.gpu_collector.sample_interval_ms = new_cfg.fast_interval_ms
        self.storage_collector.sample_interval_ms = new_cfg.fast_interval_ms
        self.network_collector.sample_interval_ms = new_cfg.fast_interval_ms
        self.process_collector.sample_interval_ms = new_cfg.processes_interval_ms
        self.battery_collector.sample_interval_ms = new_cfg.battery_interval_ms

    def get_latest_snapshot(self) -> Optional[TelemetrySnapshot]:
        return self._latest_snapshot

    async def subscribe(self) -> asyncio.Queue[Dict[str, Any]]:
        q: asyncio.Queue[Dict[str, Any]] = asyncio.Queue(maxsize=self.settings.ws_client_queue_size)
        async with self._sub_lock:
            self._subscribers.add(q)
        return q

    async def unsubscribe(self, q: asyncio.Queue[Dict[str, Any]]) -> None:
        async with self._sub_lock:
            self._subscribers.discard(q)

    async def _broadcast(self, message: Dict[str, Any]) -> None:
        async with self._sub_lock:
            targets = list(self._subscribers)
        for q in targets:
            if q.full():
                try:
                    q.get_nowait()  # Drop oldest frame under backpressure
                except asyncio.QueueEmpty:
                    pass
            try:
                q.put_nowait(message)
            except asyncio.QueueFull:
                pass

    async def broadcast_alert_event(self, event_name: str, alert_dict: Dict[str, Any]) -> None:
        await self._broadcast(
            {
                "type": "alert",
                "timestamp_utc": format_utc(),
                "sequence": self._sequence,
                "event": event_name,
                "alert": alert_dict,
            }
        )

    def _build_snapshot(self) -> TelemetrySnapshot:
        self._sequence += 1
        stale_ms = self.settings.stale_after_ms

        collectors_meta = {
            "cpu": self.cpu_collector.get_meta(stale_ms),
            "memory": self.memory_collector.get_meta(stale_ms),
            "gpu": self.gpu_collector.get_meta(stale_ms),
            "storage": self.storage_collector.get_meta(stale_ms),
            "network": self.network_collector.get_meta(stale_ms),
            "thermals": self.thermals_collector.get_meta(stale_ms),
            "battery": self.battery_collector.get_meta(stale_ms),
            "processes": self.process_collector.get_meta(stale_ms),
        }

        statuses = {m.status for m in collectors_meta.values()}
        if not self._collectors_ready:
            freshness = "initializing"
        elif "stale" in statuses:
            freshness = "stale"
        elif "error" in statuses or "unavailable" in statuses or "partial" in statuses:
            freshness = "degraded"
        else:
            freshness = "live"

        cpu = self.cpu_collector.get_cached() or CpuTelemetry(
            status="unavailable", source="initializing", sources=CpuSources()
        )
        memory = self.memory_collector.get_cached() or MemoryTelemetry(
            status="unavailable", source="initializing", pressure_level="unknown"
        )
        gpus = self.gpu_collector.get_cached() or []
        storage = self.storage_collector.get_cached() or StorageTelemetry(status="unavailable", source="initializing")
        network = self.network_collector.get_cached() or NetworkTelemetry(
            status="unavailable", source="initializing", active_interface_count=0
        )
        thermals = self.thermals_collector.get_cached() or ThermalsTelemetry(
            status="unavailable",
            source="initializing",
            lhm_available=False,
            lhm_elevated=False,
            summary=ThermalsSummary(),
        )
        battery = self.battery_collector.get_cached() or BatteryTelemetry(
            present=False,
            status="unavailable",
            source="initializing",
            charging_state="unknown",
        )

        # Share NVML per-PID VRAM readings with process collector
        vram_map: Dict[int, int] = {}
        for g in gpus:
            if g.processes:
                for gp in g.processes:
                    if gp.used_vram_bytes is not None:
                        vram_map[gp.pid] = vram_map.get(gp.pid, 0) + gp.used_vram_bytes
        self.process_collector.update_gpu_vram_map(vram_map)

        snap = TelemetrySnapshot(
            api_version=self.settings.api_version,
            sequence=self._sequence,
            timestamp_utc=format_utc(),
            freshness=freshness,  # type: ignore[arg-type]
            stale_after_ms=stale_ms,
            host=HostSummary(hostname=self._hostname, os=self._os_label),
            collectors=collectors_meta,
            cpu=cpu,
            memory=memory,
            gpus=gpus,
            storage=storage,
            network=network,
            thermals=thermals,
            battery=battery,
            alerts_summary=self.diagnostics.get_summary(),
        )
        return snap

    async def _poll_fast_once(self) -> None:
        await asyncio.gather(
            self.cpu_collector.poll(),
            self.memory_collector.poll(),
            self.gpu_collector.poll(),
            self.storage_collector.poll(),
            self.network_collector.poll(),
            return_exceptions=True,
        )
        snap = self._build_snapshot()
        # Evaluate deterministic alerts & ingest into SQLite ring/buckets off the event loop
        events = await asyncio.to_thread(self.diagnostics.evaluate, snap, self._user_settings)
        snap.alerts_summary = self.diagnostics.get_summary()
        self._latest_snapshot = snap
        await asyncio.to_thread(self.db.ingest_snapshot, snap)

        await self._broadcast(
            {
                "type": "telemetry",
                "timestamp_utc": snap.timestamp_utc,
                "sequence": snap.sequence,
                "data": snap.model_dump(),
            }
        )
        for ev_name, alert in events:
            await self.broadcast_alert_event(ev_name, alert.model_dump())

    async def _fast_loop(self) -> None:
        last_wall = time.time()
        while self._running:
            t0 = time.monotonic()
            now_wall = time.time()
            # Suspend/resume detection (large wall clock jump compared to expected interval)
            if abs(now_wall - last_wall) > 15.0:
                logger.info("System resume or clock jump detected (%.1fs); refreshing slow collectors.", now_wall - last_wall)
                await asyncio.gather(
                    self.thermals_collector.poll(),
                    self.battery_collector.poll(),
                    return_exceptions=True,
                )
            last_wall = now_wall

            await self._poll_fast_once()
            interval_sec = max(0.5, self._user_settings.fast_interval_ms / 1000.0)
            elapsed = time.monotonic() - t0
            await asyncio.sleep(max(0.05, interval_sec - elapsed))

    async def _periodic_loop(self, collector: Any, interval_attr: str) -> None:
        while self._running:
            interval_ms = getattr(self._user_settings, interval_attr, collector.sample_interval_ms)
            await asyncio.sleep(max(1.0, interval_ms / 1000.0))
            if not self._running:
                break
            await collector.poll()

    async def _thermals_loop(self) -> None:
        while self._running:
            await asyncio.sleep(max(1.0, self.settings.thermals_interval_ms / 1000.0))
            if not self._running:
                break
            await self.thermals_collector.poll()

    async def _retention_loop(self) -> None:
        while self._running:
            await asyncio.sleep(3600.0)
            if not self._running:
                break
            try:
                await asyncio.to_thread(self.db.enforce_retention, self._user_settings.retention_days)
            except Exception:
                logger.exception("Retention cleanup failed")

    async def start(self) -> None:
        if self._running:
            return
        self._running = True

        # Prime thermal/battery/processes + baseline fast pass in parallel so initial snapshot is real
        await asyncio.gather(
            self.thermals_collector.poll(),
            self.battery_collector.poll(),
            self.process_collector.poll(),
            self.cpu_collector.poll(),
            self.memory_collector.poll(),
            self.gpu_collector.poll(),
            self.storage_collector.poll(),
            self.network_collector.poll(),
            return_exceptions=True,
        )
        # Second quick pass for rate-based collectors (network/storage/cpu/processes)
        await asyncio.sleep(0.25)
        self._collectors_ready = True
        await self._poll_fast_once()
        await self.process_collector.poll()

        self._tasks = [
            asyncio.create_task(self._fast_loop(), name="zor-fast-telemetry"),
            asyncio.create_task(self._thermals_loop(), name="zor-thermals"),
            asyncio.create_task(self._periodic_loop(self.process_collector, "processes_interval_ms"), name="zor-processes"),
            asyncio.create_task(self._periodic_loop(self.battery_collector, "battery_interval_ms"), name="zor-battery"),
            asyncio.create_task(self._retention_loop(), name="zor-retention"),
        ]

    async def stop(self) -> None:
        self._running = False
        for t in self._tasks:
            t.cancel()
        if self._tasks:
            await asyncio.gather(*self._tasks, return_exceptions=True)
        self._tasks.clear()

        await asyncio.to_thread(self.thermals_collector.shutdown)
        await asyncio.to_thread(self.gpu_collector.shutdown)
        await asyncio.to_thread(get_pdh_manager().close_all)
        await asyncio.to_thread(self.db.flush_pending_history, True)
