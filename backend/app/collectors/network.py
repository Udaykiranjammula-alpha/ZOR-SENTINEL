"""Network monitoring collector (interfaces, rate deltas, counter-reset safety, connections)."""

from __future__ import annotations

import ipaddress
import socket
import time
from typing import Any, Dict, List, Optional, Tuple

import psutil

from app.collectors.base import BaseCollector
from app.core.win32_native import get_wlan_interface_metrics
from app.core.win32_wmi import query_wmi
from app.models.api import NetworkConnectionItem
from app.models.telemetry import NetworkInterfaceItem, NetworkTelemetry


def _classify_interface(name: str, desc: Optional[str]) -> Tuple[str, bool]:
    combined = f"{name} {desc or ''}".lower()
    if "loopback" in combined:
        return "loopback", True
    if any(k in combined for k in ("tailscale", "wireguard", "openvpn", "tap-windows", "wintun", "vpn", "anyconnect", "nordlynx")):
        return "vpn", True
    if any(
        k in combined
        for k in (
            "virtualbox",
            "vmware",
            "hyper-v",
            "vethernet",
            "wsl",
            "virtual",
            "teredo",
            "6to4",
            "isatap",
            "local area connection*",
        )
    ):
        return "virtual", True
    if "bluetooth" in combined:
        return "bluetooth", False
    if any(k in combined for k in ("wi-fi", "wifi", "wlan", "wireless", "802.11")):
        return "wifi", False
    if any(k in combined for k in ("ethernet", "gbe", "pci", "realtek", "intel(r) i2", "lan")):
        return "ethernet", False
    return "other", False


class NetworkCollector(BaseCollector[NetworkTelemetry]):
    """Collects network interface throughput, link state, IPs, and active TCP/UDP connections."""

    name = "network"
    default_source = "psutil+wmi_netadapter"

    def __init__(self, sample_interval_ms: int = 1000) -> None:
        super().__init__(sample_interval_ms=sample_interval_ms, timeout_seconds=4.0)
        self._prev_counters: Dict[str, Any] = {}
        self._prev_time: Optional[float] = None
        self._adapter_meta: Dict[str, Dict[str, Any]] = {}
        self._last_meta_refresh: float = 0.0

    def _refresh_adapter_meta(self) -> None:
        now = time.monotonic()
        if (now - self._last_meta_refresh) < 30.0 and self._adapter_meta:
            return
        self._last_meta_refresh = now
        try:
            rows = query_wmi(
                "root\\cimv2",
                "SELECT NetConnectionID, Name, Description, NetConnectionStatus, Speed, PhysicalAdapter "
                "FROM Win32_NetworkAdapter WHERE NetConnectionID IS NOT NULL",
                ["NetConnectionID", "Name", "Description", "NetConnectionStatus", "Speed", "PhysicalAdapter"],
            )
            meta: Dict[str, Dict[str, Any]] = {}
            for r in rows:
                name = str(r.get("NetConnectionID") or "").strip()
                if name:
                    meta[name] = r
            if meta:
                self._adapter_meta = meta
        except Exception:
            pass

    def collect_sync(self) -> NetworkTelemetry:
        self._refresh_adapter_meta()
        wlan_metrics = get_wlan_interface_metrics()

        now = time.monotonic()
        dt = (now - self._prev_time) if self._prev_time is not None else 0.0
        io_per_nic = psutil.net_io_counters(pernic=True)
        if_stats = psutil.net_if_stats()
        if_addrs = psutil.net_if_addrs()

        all_names = sorted(set(io_per_nic.keys()) | set(if_stats.keys()) | set(self._adapter_meta.keys()))
        interfaces: List[NetworkInterfaceItem] = []

        total_up_bps = 0.0
        total_down_bps = 0.0
        total_sent = 0
        total_recv = 0
        active_count = 0
        has_rates = dt > 0.05

        for nic in all_names:
            meta = self._adapter_meta.get(nic, {})
            desc_raw = meta.get("Description") or meta.get("Name")
            desc = str(desc_raw).strip() if desc_raw else None
            iface_type, heuristic_virtual = _classify_interface(nic, desc)
            is_virtual = heuristic_virtual or (meta.get("PhysicalAdapter") is False)

            if iface_type == "loopback":
                continue

            stats = if_stats.get(nic)
            io = io_per_nic.get(nic)
            addrs = if_addrs.get(nic, [])

            # Determine status cleanly from Win32_NetworkAdapter.NetConnectionStatus & psutil
            status = "unknown"
            ncs = meta.get("NetConnectionStatus")
            if ncs is not None:
                ncs_int = int(ncs)
                # 2=Connected, 7=Media disconnected, 4=Hardware disabled, 0/3/5/6=Disconnected/Not present
                if ncs_int == 2:
                    status = "up"
                elif ncs_int == 7:
                    status = "disconnected"
                elif ncs_int in (4, 5, 6):
                    status = "not_present"
                else:
                    status = "disconnected"
            elif stats is not None:
                status = "up" if stats.isup else "disconnected"

            if status == "up":
                active_count += 1

            ipv4: List[str] = []
            ipv6: List[str] = []
            for a in addrs:
                if a.family == socket.AF_INET:
                    # Omit 169.254.x.x APIPA link-local addresses on disconnected adapters
                    if a.address.startswith("169.254.") and status != "up":
                        continue
                    ipv4.append(a.address)
                elif a.family == socket.AF_INET6:
                    addr_clean = a.address.split("%")[0]
                    try:
                        ip_obj = ipaddress.IPv6Address(addr_clean)
                        if not ip_obj.is_link_local:
                            ipv6.append(addr_clean)
                    except ValueError:
                        pass

            link_mbps: Optional[float] = None
            if stats is not None and stats.speed and 0 < stats.speed < 1_000_000:
                link_mbps = round(float(stats.speed), 2)
            elif meta.get("Speed") is not None:
                try:
                    bps = float(meta["Speed"])
                    # Filter Windows INT64_MAX (9223372036854775807) unknown speed sentinel
                    if 0 < bps < 1_000_000_000_000:
                        link_mbps = round(bps / 1_000_000.0, 2)
                except (ValueError, TypeError):
                    pass

            up_bps: Optional[float] = None
            down_bps: Optional[float] = None
            bytes_sent: Optional[int] = int(io.bytes_sent) if io else None
            bytes_recv: Optional[int] = int(io.bytes_recv) if io else None

            if io is not None:
                total_sent += int(io.bytes_sent)
                total_recv += int(io.bytes_recv)
                if has_rates and nic in self._prev_counters:
                    prev = self._prev_counters[nic]
                    # Guard against counter resets / adapter reconnects
                    if io.bytes_sent >= prev.bytes_sent and io.bytes_recv >= prev.bytes_recv:
                        up_bps = round((io.bytes_sent - prev.bytes_sent) / dt, 2)
                        down_bps = round((io.bytes_recv - prev.bytes_recv) / dt, 2)
                        if not is_virtual:
                            total_up_bps += up_bps
                            total_down_bps += down_bps
                    else:
                        up_bps = 0.0
                        down_bps = 0.0

            signal_quality: Optional[float] = None
            if iface_type == "wifi" and status == "up":
                w_info = wlan_metrics.get((desc or "").lower())
                if not w_info and len(wlan_metrics) == 1:
                    w_info = next(iter(wlan_metrics.values()))
                if w_info:
                    signal_quality = w_info.get("signal_percent")
                    if link_mbps is None:
                        rx = w_info.get("rx_mbps") or 0.0
                        tx = w_info.get("tx_mbps") or 0.0
                        if max(rx, tx) > 0:
                            link_mbps = max(rx, tx)

            interfaces.append(
                NetworkInterfaceItem(
                    name=nic,
                    description=desc,
                    interface_type=iface_type,  # type: ignore[arg-type]
                    status=status,  # type: ignore[arg-type]
                    is_virtual=is_virtual,
                    ipv4_addresses=ipv4,
                    ipv6_addresses=ipv6,
                    link_speed_mbps=link_mbps,
                    upload_bytes_per_sec=up_bps,
                    download_bytes_per_sec=down_bps,
                    bytes_sent=bytes_sent,
                    bytes_received=bytes_recv,
                    packets_sent=int(io.packets_sent) if io else None,
                    packets_received=int(io.packets_recv) if io else None,
                    errors_in=int(io.errin) if io else None,
                    errors_out=int(io.errout) if io else None,
                    drops_in=int(io.dropin) if io else None,
                    drops_out=int(io.dropout) if io else None,
                    signal_quality_percent=signal_quality,
                )
            )

        self._prev_counters = dict(io_per_nic)
        self._prev_time = now

        return NetworkTelemetry(
            status="ok",
            source="psutil+wmi_netadapter",
            total_upload_bytes_per_sec=round(total_up_bps, 2) if has_rates else None,
            total_download_bytes_per_sec=round(total_down_bps, 2) if has_rates else None,
            total_bytes_sent=total_sent,
            total_bytes_received=total_recv,
            active_interface_count=active_count,
            interfaces=interfaces,
        )

    @staticmethod
    def get_active_connections() -> List[NetworkConnectionItem]:
        """Collect active TCP and UDP sockets safely without packet inspection."""
        pid_names: Dict[int, str] = {}
        for p in psutil.process_iter(["pid", "name"]):
            try:
                pid_names[int(p.info["pid"])] = str(p.info["name"] or "")
            except (psutil.NoSuchProcess, psutil.AccessDenied):
                pass

        items: List[NetworkConnectionItem] = []
        for c in psutil.net_connections(kind="inet"):
            proto = "tcp" if c.type == socket.SOCK_STREAM else "udp"
            laddr = c.laddr.ip if c.laddr else ""
            lport = int(c.laddr.port) if c.laddr else 0
            raddr = c.raddr.ip if c.raddr else None
            rport = int(c.raddr.port) if c.raddr else None
            pid = int(c.pid) if c.pid is not None else None
            pname = pid_names.get(pid) if pid is not None else None
            state = c.status if (proto == "tcp" and c.status and c.status != "NONE") else None
            items.append(
                NetworkConnectionItem(
                    protocol=proto,  # type: ignore[arg-type]
                    local_address=laddr,
                    local_port=lport,
                    remote_address=raddr,
                    remote_port=rport,
                    state=state,
                    pid=pid,
                    process_name=pname,
                )
            )
        return items
