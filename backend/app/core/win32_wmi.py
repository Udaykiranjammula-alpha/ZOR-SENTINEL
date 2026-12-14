"""Thread-safe Windows WMI / CIM query helper with clean COM lifecycle."""

from __future__ import annotations

import threading
from typing import Any, Dict, List


_WMI_INIT_LOCK = threading.Lock()


def _exec_wmi_query(namespace: str, wql: str, properties: List[str]) -> List[Dict[str, Any]]:
    import win32com.client

    locator = None
    svc = None
    rows = None
    row = None
    try:
        locator = win32com.client.Dispatch("WbemScripting.SWbemLocator")
        svc = locator.ConnectServer(".", namespace)
        rows = svc.ExecQuery(wql)
        result: List[Dict[str, Any]] = []
        for row in rows:
            item: Dict[str, Any] = {}
            for prop in properties:
                try:
                    val = getattr(row, prop)
                except Exception:
                    val = None
                item[prop] = val
            result.append(item)
        return result
    finally:
        # Release all COM references in-frame (including during exceptions) prior to CoUninitialize()
        row = None
        rows = None
        svc = None
        locator = None


def query_wmi(namespace: str, wql: str, properties: List[str]) -> List[Dict[str, Any]]:
    """Execute a synchronous WMI query safely with deterministic COM release before CoUninitialize."""
    import pythoncom

    pythoncom.CoInitialize()
    err_msg: str | None = None
    try:
        try:
            return _exec_wmi_query(namespace, wql, properties)
        except Exception as exc:
            # Capture plain string and break frame/traceback links holding COM pointers
            err_msg = f"WMI query failed ({namespace}): {exc}"
    finally:
        pythoncom.CoUninitialize()
    raise RuntimeError(err_msg)
