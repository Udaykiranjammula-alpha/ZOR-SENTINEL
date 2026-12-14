"""Process identity verification and critical Windows process protection."""

from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Optional, Tuple

import psutil


# Windows system/session-critical executables that must never be terminated remotely or locally via ZOR Sentinel
CRITICAL_WINDOWS_PROCESS_NAMES = frozenset(
    {
        "system idle process",
        "system",
        "registry",
        "memory compression",
        "secure system",
        "smss.exe",
        "csrss.exe",
        "wininit.exe",
        "services.exe",
        "lsass.exe",
        "lsaiso.exe",
        "lsm.exe",
        "winlogon.exe",
        "fontdrvhost.exe",
        "dwm.exe",
        "svchost.exe",
        "sihost.exe",
        "dashost.exe",
        "audiodg.exe",
        "zorsensorbridge.exe",
    }
)

CRITICAL_PIDS = frozenset({0, 4})


@dataclass
class ProtectionCheck:
    is_protected: bool
    reason: Optional[str]


def check_process_protection(pid: int, name: str, exe_path: Optional[str] = None) -> ProtectionCheck:
    """Return whether a process is protected from termination."""
    if pid in CRITICAL_PIDS:
        return ProtectionCheck(True, "Critical Windows kernel/system PID cannot be terminated.")
    if pid == os.getpid():
        return ProtectionCheck(True, "ZOR Sentinel backend process cannot terminate itself.")

    lowered = (name or "").strip().lower()
    if lowered in CRITICAL_WINDOWS_PROCESS_NAMES:
        return ProtectionCheck(True, f"Critical Windows or Sentinel process '{name}' is protected.")

    if exe_path:
        norm = exe_path.lower()
        if norm.endswith("\\zorsensorbridge.exe"):
            return ProtectionCheck(True, "ZOR Sentinel hardware sensor bridge is protected.")
    return ProtectionCheck(False, None)


def verify_process_identity(
    pid: int,
    expected_create_time: float,
    tolerance_seconds: float = 0.05,
) -> Tuple[bool, Optional[psutil.Process], str]:
    """Verify target PID exists and matches expected creation timestamp to prevent PID reuse bugs."""
    try:
        proc = psutil.Process(pid)
        actual_create_time = float(proc.create_time())
    except psutil.NoSuchProcess:
        return False, None, "PROCESS_NOT_FOUND"
    except psutil.AccessDenied:
        return False, None, "PERMISSION_DENIED"

    if abs(actual_create_time - float(expected_create_time)) > tolerance_seconds:
        return False, proc, "PID_REUSE_MISMATCH"
    return True, proc, "OK"
