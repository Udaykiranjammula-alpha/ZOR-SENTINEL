"""Confirmed Windows system shutdown and restart execution wrapper."""

from __future__ import annotations

import logging
import subprocess
from typing import Optional, Tuple

logger = logging.getLogger(__name__)


class PowerManagementService:
    """Executes OS shutdown/restart only when explicitly confirmed and not disabled for testing."""

    def __init__(self, disable_execution: bool = False) -> None:
        self.disable_execution = disable_execution

    def schedule_power_action(
        self,
        action: str,  # "shutdown" | "restart"
        delay_seconds: int = 5,
        force: bool = False,
        reason: Optional[str] = None,
    ) -> Tuple[bool, str]:
        """Schedule native Windows shutdown or restart via shutdown.exe."""
        if action not in ("shutdown", "restart"):
            return False, f"Invalid power action: {action}"
        if self.disable_execution:
            logger.info("Power execution disabled by config; suppressed %s (delay=%ds)", action, delay_seconds)
            return True, "DRY_RUN_SUPPRESSED"

        flag = "/r" if action == "restart" else "/s"
        cmd = ["shutdown.exe", flag, "/t", str(int(delay_seconds))]
        if force:
            cmd.append("/f")
        if reason:
            safe_comment = "".join(c for c in reason if c.isprintable() and c not in ('"', "'", "`"))[:120]
            if safe_comment:
                cmd.extend(["/c", safe_comment])

        res = subprocess.run(cmd, capture_output=True, text=True, timeout=5)
        if res.returncode != 0:
            err = (res.stderr or res.stdout or f"exit code {res.returncode}").strip()
            return False, err
        return True, "SCHEDULED"
