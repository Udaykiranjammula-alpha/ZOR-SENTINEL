"""Base collector abstraction with thread isolation, timeouts, and freshness tracking."""

from __future__ import annotations

import asyncio
import logging
import time
from abc import ABC, abstractmethod
from typing import Generic, Optional, TypeVar

from app.core.time_utils import format_utc
from app.models.telemetry import AvailabilityStatus, CollectorMeta

logger = logging.getLogger(__name__)

T = TypeVar("T")


class BaseCollector(ABC, Generic[T]):
    """Asynchronous wrapper around blocking native Windows telemetry calls."""

    name: str = "base"
    default_source: str = "native"

    def __init__(self, sample_interval_ms: int = 1000, timeout_seconds: float = 4.0) -> None:
        self.sample_interval_ms = sample_interval_ms
        self.timeout_seconds = timeout_seconds
        self._last_data: Optional[T] = None
        self._last_updated_mono: Optional[float] = None
        self._last_updated_utc: Optional[str] = None
        self._last_status: AvailabilityStatus = "unavailable"
        self._last_source: str = self.default_source
        self._last_error: Optional[str] = None

    @abstractmethod
    def collect_sync(self) -> T:
        """Execute synchronous hardware polling inside a worker thread."""

    def extract_status_and_source(self, data: T) -> tuple[AvailabilityStatus, str]:
        status = getattr(data, "status", "ok")
        source = getattr(data, "source", self.default_source)
        return status, source

    async def poll(self) -> Optional[T]:
        """Poll collector safely with timeout and exception isolation."""
        try:
            data = await asyncio.wait_for(asyncio.to_thread(self.collect_sync), timeout=self.timeout_seconds)
            self._last_data = data
            self._last_updated_mono = time.monotonic()
            self._last_updated_utc = format_utc()
            status, source = self.extract_status_and_source(data)
            self._last_status = status
            self._last_source = source
            self._last_error = None
            return data
        except asyncio.TimeoutError:
            self._last_error = f"Collector '{self.name}' timed out after {self.timeout_seconds:.1f}s"
            self._last_status = "stale" if self._last_data is not None else "error"
            logger.warning(self._last_error)
            return self._last_data
        except Exception as exc:
            self._last_error = f"{type(exc).__name__}: {exc}"
            self._last_status = "error" if self._last_data is None else "stale"
            logger.exception("Collector '%s' failed", self.name)
            return self._last_data

    def get_cached(self) -> Optional[T]:
        return self._last_data

    def get_meta(self, stale_after_ms: int = 5000) -> CollectorMeta:
        age_ms: Optional[int] = None
        status = self._last_status
        if self._last_updated_mono is not None:
            age_ms = max(0, int((time.monotonic() - self._last_updated_mono) * 1000))
            threshold = max(stale_after_ms, self.sample_interval_ms * 3)
            if age_ms > threshold and status in ("ok", "partial"):
                status = "stale"
        return CollectorMeta(
            status=status,
            source=self._last_source,
            updated_at_utc=self._last_updated_utc,
            age_ms=age_ms,
            sample_interval_ms=self.sample_interval_ms,
            error=self._last_error,
        )
