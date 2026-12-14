"""Direct Windows Win32 API bindings via ctypes (no subprocess overhead)."""

from __future__ import annotations

import ctypes
from ctypes import wintypes
from dataclasses import dataclass
import struct
from typing import Any, Dict, List, Optional
import winreg


kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
psapi = ctypes.WinDLL("psapi", use_last_error=True)
advapi32 = ctypes.WinDLL("advapi32", use_last_error=True)
setupapi = ctypes.WinDLL("setupapi", use_last_error=True)
ntdll = ctypes.WinDLL("ntdll", use_last_error=True)


class UNICODE_STRING(ctypes.Structure):
    _fields_ = [
        ("Length", wintypes.USHORT),
        ("MaximumLength", wintypes.USHORT),
        ("Buffer", ctypes.c_void_p),
    ]


class CLIENT_ID(ctypes.Structure):
    _fields_ = [
        ("UniqueProcess", ctypes.c_void_p),
        ("UniqueThread", ctypes.c_void_p),
    ]


class SYSTEM_THREAD_INFORMATION(ctypes.Structure):
    _fields_ = [
        ("KernelTime", ctypes.c_int64),
        ("UserTime", ctypes.c_int64),
        ("CreateTime", ctypes.c_int64),
        ("WaitTime", wintypes.ULONG),
        ("StartAddress", ctypes.c_void_p),
        ("ClientId", CLIENT_ID),
        ("Priority", ctypes.c_int32),
        ("BasePriority", ctypes.c_int32),
        ("ContextSwitches", wintypes.ULONG),
        ("ThreadState", wintypes.ULONG),
        ("WaitReason", wintypes.ULONG),
    ]


class SYSTEM_PROCESS_INFORMATION(ctypes.Structure):
    _fields_ = [
        ("NextEntryOffset", wintypes.ULONG),
        ("NumberOfThreads", wintypes.ULONG),
        ("WorkingSetPrivateSize", ctypes.c_int64),
        ("HardFaultCount", wintypes.ULONG),
        ("NumberOfThreadsHighWatermark", wintypes.ULONG),
        ("CycleTime", ctypes.c_uint64),
        ("CreateTime", ctypes.c_int64),
        ("UserTime", ctypes.c_int64),
        ("KernelTime", ctypes.c_int64),
        ("ImageName", UNICODE_STRING),
        ("BasePriority", ctypes.c_int32),
        ("UniqueProcessId", ctypes.c_void_p),
        ("InheritedFromUniqueProcessId", ctypes.c_void_p),
        ("HandleCount", wintypes.ULONG),
        ("SessionId", wintypes.ULONG),
        ("UniqueProcessKey", ctypes.c_void_p),
        ("PeakVirtualSize", ctypes.c_size_t),
        ("VirtualSize", ctypes.c_size_t),
        ("PageFaultCount", wintypes.ULONG),
        ("PeakWorkingSetSize", ctypes.c_size_t),
        ("WorkingSetSize", ctypes.c_size_t),
        ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
        ("QuotaPagedPoolUsage", ctypes.c_size_t),
        ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
        ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
        ("PagefileUsage", ctypes.c_size_t),
        ("PeakPagefileUsage", ctypes.c_size_t),
        ("PrivatePageCount", ctypes.c_size_t),
        ("ReadOperationCount", ctypes.c_int64),
        ("WriteOperationCount", ctypes.c_int64),
        ("OtherOperationCount", ctypes.c_int64),
        ("ReadTransferCount", ctypes.c_int64),
        ("WriteTransferCount", ctypes.c_int64),
        ("OtherTransferCount", ctypes.c_int64),
    ]


@dataclass
class NativeProcessEntry:
    pid: int
    ppid: int
    name: str
    status: str
    num_threads: int
    handle_count: int
    create_time_raw: int
    create_time_epoch: Optional[float]
    cpu_time_100ns: int
    working_set_bytes: int
    private_bytes: int
    read_bytes: int
    write_bytes: int


_FILETIME_EPOCH_DIFF_SEC = 11644473600.0
_SYSTEM_PROCESS_INFORMATION_CLASS = 5
_STATUS_INFO_LENGTH_MISMATCH = 0xC0000004


def enumerate_processes_native() -> Optional[List[NativeProcessEntry]]:
    """Enumerate all Windows processes in one NtQuerySystemInformation(5) syscall (~12-18ms total).
    Returns None on non-64-bit Python or if the kernel call cannot be decoded cleanly.
    """
    if ctypes.sizeof(ctypes.c_void_p) != 8:
        return None

    size = 1024 * 1024
    buf = None
    for _ in range(8):
        candidate = (ctypes.c_ubyte * size)()
        ret_len = wintypes.ULONG(0)
        status = ntdll.NtQuerySystemInformation(
            _SYSTEM_PROCESS_INFORMATION_CLASS,
            candidate,
            size,
            ctypes.byref(ret_len),
        )
        if status == 0:
            buf = candidate
            break
        if (status & 0xFFFFFFFF) == _STATUS_INFO_LENGTH_MISMATCH:
            size = max(size * 2, int(ret_len.value) + 65536)
        else:
            return None

    if buf is None:
        return None

    base = ctypes.addressof(buf)
    spi_sz = ctypes.sizeof(SYSTEM_PROCESS_INFORMATION)
    sti_sz = ctypes.sizeof(SYSTEM_THREAD_INFORMATION)
    entries: List[NativeProcessEntry] = []
    offset = 0

    while True:
        spi = SYSTEM_PROCESS_INFORMATION.from_address(base + offset)
        pid = int(spi.UniqueProcessId or 0)
        ppid = int(spi.InheritedFromUniqueProcessId or 0)

        if pid == 0:
            name = "System Idle Process"
        elif spi.ImageName.Buffer and spi.ImageName.Length > 0:
            name = ctypes.wstring_at(spi.ImageName.Buffer, spi.ImageName.Length // 2)
        else:
            name = f"pid-{pid}"

        # Matches psutil Windows suspension check: Waiting (5) with WaitReason Suspended (5)
        is_suspended = False
        n_threads = int(spi.NumberOfThreads)
        if pid != 0 and n_threads > 0:
            is_suspended = True
            t_base = base + offset + spi_sz
            for idx in range(n_threads):
                sti = SYSTEM_THREAD_INFORMATION.from_address(t_base + idx * sti_sz)
                if not (sti.ThreadState == 5 and sti.WaitReason == 5):
                    is_suspended = False
                    break

        ctime_raw = int(spi.CreateTime)
        ctime_epoch: Optional[float] = None
        if ctime_raw > 116444736000000000:
            ctime_epoch = round(ctime_raw / 10_000_000.0 - _FILETIME_EPOCH_DIFF_SEC, 6)

        entries.append(
            NativeProcessEntry(
                pid=pid,
                ppid=ppid,
                name=name,
                status="stopped" if is_suspended else "running",
                num_threads=n_threads,
                handle_count=int(spi.HandleCount),
                create_time_raw=ctime_raw,
                create_time_epoch=ctime_epoch,
                cpu_time_100ns=int(spi.UserTime) + int(spi.KernelTime),
                working_set_bytes=int(spi.WorkingSetSize),
                private_bytes=int(spi.PrivatePageCount or spi.PagefileUsage),
                read_bytes=max(0, int(spi.ReadTransferCount)),
                write_bytes=max(0, int(spi.WriteTransferCount)),
            )
        )

        if spi.NextEntryOffset == 0:
            break
        offset += int(spi.NextEntryOffset)

    return entries


_SID_NAME_CACHE: Dict[bytes, str] = {}
_PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
_TOKEN_QUERY = 0x0008
_TokenUser = 1


def _win32_proc_configure() -> None:
    kernel32.OpenProcess.restype = ctypes.c_void_p
    kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    kernel32.QueryFullProcessImageNameW.argtypes = [
        ctypes.c_void_p,
        wintypes.DWORD,
        ctypes.c_wchar_p,
        ctypes.POINTER(wintypes.DWORD),
    ]
    advapi32.OpenProcessToken.argtypes = [
        ctypes.c_void_p,
        wintypes.DWORD,
        ctypes.POINTER(ctypes.c_void_p),
    ]
    advapi32.GetTokenInformation.argtypes = [
        ctypes.c_void_p,
        ctypes.c_int,
        ctypes.c_void_p,
        wintypes.DWORD,
        ctypes.POINTER(wintypes.DWORD),
    ]
    advapi32.LookupAccountSidW.argtypes = [
        ctypes.c_wchar_p,
        ctypes.c_void_p,
        ctypes.c_wchar_p,
        ctypes.POINTER(wintypes.DWORD),
        ctypes.c_wchar_p,
        ctypes.POINTER(wintypes.DWORD),
        ctypes.POINTER(wintypes.DWORD),
    ]
    advapi32.GetLengthSid.argtypes = [ctypes.c_void_p]
    advapi32.GetLengthSid.restype = wintypes.DWORD


_win32_proc_configure()


def get_process_exe_and_owner(pid: int) -> tuple[Optional[str], Optional[str]]:
    """Query process executable path and DOMAIN\\user via Win32 limited query + cached SID lookup."""
    if pid == 0 or pid == 4:
        return (None, "NT AUTHORITY\\SYSTEM")

    h_proc = kernel32.OpenProcess(_PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
    if not h_proc:
        return (None, None)

    exe_path: Optional[str] = None
    owner: Optional[str] = None
    try:
        buf = ctypes.create_unicode_buffer(520)
        sz = wintypes.DWORD(520)
        if kernel32.QueryFullProcessImageNameW(ctypes.c_void_p(h_proc), 0, buf, ctypes.byref(sz)):
            exe_path = buf.value or None

        h_tok = ctypes.c_void_p()
        if advapi32.OpenProcessToken(ctypes.c_void_p(h_proc), _TOKEN_QUERY, ctypes.byref(h_tok)):
            try:
                tbuf = (ctypes.c_ubyte * 128)()
                ret = wintypes.DWORD(0)
                if advapi32.GetTokenInformation(h_tok, _TokenUser, tbuf, 128, ctypes.byref(ret)):
                    psid = ctypes.c_void_p.from_address(ctypes.addressof(tbuf)).value
                    if psid:
                        slen = int(advapi32.GetLengthSid(psid))
                        if 8 <= slen <= 80:
                            skey = ctypes.string_at(psid, slen)
                            cached = _SID_NAME_CACHE.get(skey)
                            if cached is not None:
                                owner = cached
                            else:
                                name_buf = ctypes.create_unicode_buffer(256)
                                name_cch = wintypes.DWORD(256)
                                dom_buf = ctypes.create_unicode_buffer(256)
                                dom_cch = wintypes.DWORD(256)
                                sid_use = wintypes.DWORD(0)
                                if advapi32.LookupAccountSidW(
                                    None,
                                    psid,
                                    name_buf,
                                    ctypes.byref(name_cch),
                                    dom_buf,
                                    ctypes.byref(dom_cch),
                                    ctypes.byref(sid_use),
                                ):
                                    owner = f"{dom_buf.value}\\{name_buf.value}" if dom_buf.value else name_buf.value
                                    _SID_NAME_CACHE[skey] = owner
            finally:
                kernel32.CloseHandle(h_tok)
    finally:
        kernel32.CloseHandle(ctypes.c_void_p(h_proc))

    return (exe_path, owner)


class MEMORYSTATUSEX(ctypes.Structure):
    _fields_ = [
        ("dwLength", wintypes.DWORD),
        ("dwMemoryLoad", wintypes.DWORD),
        ("ullTotalPhys", ctypes.c_uint64),
        ("ullAvailPhys", ctypes.c_uint64),
        ("ullTotalPageFile", ctypes.c_uint64),
        ("ullAvailPageFile", ctypes.c_uint64),
        ("ullTotalVirtual", ctypes.c_uint64),
        ("ullAvailVirtual", ctypes.c_uint64),
        ("ullAvailExtendedVirtual", ctypes.c_uint64),
    ]


class PERFORMANCE_INFORMATION(ctypes.Structure):
    _fields_ = [
        ("cb", wintypes.DWORD),
        ("CommitTotal", ctypes.c_size_t),
        ("CommitLimit", ctypes.c_size_t),
        ("CommitPeak", ctypes.c_size_t),
        ("PhysicalTotal", ctypes.c_size_t),
        ("PhysicalAvailable", ctypes.c_size_t),
        ("SystemCache", ctypes.c_size_t),
        ("KernelTotal", ctypes.c_size_t),
        ("KernelPaged", ctypes.c_size_t),
        ("KernelNonpaged", ctypes.c_size_t),
        ("PageSize", ctypes.c_size_t),
        ("HandleCount", wintypes.DWORD),
        ("ProcessCount", wintypes.DWORD),
        ("ThreadCount", wintypes.DWORD),
    ]


@dataclass
class NativeMemoryInfo:
    physical_total_bytes: int
    physical_available_bytes: int
    physical_used_bytes: int
    physical_utilization_percent: float
    committed_bytes: int
    commit_limit_bytes: int
    commit_utilization_percent: float
    cached_bytes: int
    kernel_paged_bytes: int
    kernel_nonpaged_bytes: int
    page_size_bytes: int
    process_count: int
    thread_count: int
    handle_count: int


def is_process_elevated() -> bool:
    """Return True if the current process token has elevated administrator privileges."""
    try:
        token = wintypes.HANDLE()
        current_proc = kernel32.GetCurrentProcess()
        TOKEN_QUERY = 0x0008
        if not advapi32.OpenProcessToken(current_proc, TOKEN_QUERY, ctypes.byref(token)):
            return False
        try:
            elevation = wintypes.DWORD(0)
            ret_len = wintypes.DWORD(0)
            TokenElevation = 20
            ok = advapi32.GetTokenInformation(
                token,
                TokenElevation,
                ctypes.byref(elevation),
                ctypes.sizeof(elevation),
                ctypes.byref(ret_len),
            )
            return bool(ok and elevation.value != 0)
        finally:
            kernel32.CloseHandle(token)
    except Exception:
        return False


def get_native_memory_info() -> Optional[NativeMemoryInfo]:
    """Read Windows physical, commit, cache, and kernel memory via GlobalMemoryStatusEx + GetPerformanceInfo."""
    mem_status = MEMORYSTATUSEX()
    mem_status.dwLength = ctypes.sizeof(MEMORYSTATUSEX)
    if not kernel32.GlobalMemoryStatusEx(ctypes.byref(mem_status)):
        return None

    perf = PERFORMANCE_INFORMATION()
    perf.cb = ctypes.sizeof(PERFORMANCE_INFORMATION)
    if not psapi.GetPerformanceInfo(ctypes.byref(perf), perf.cb):
        return None

    page_size = int(perf.PageSize)
    phys_total = int(mem_status.ullTotalPhys)
    phys_avail = int(mem_status.ullAvailPhys)
    phys_used = max(0, phys_total - phys_avail)
    phys_pct = (phys_used / phys_total * 100.0) if phys_total > 0 else 0.0

    committed = int(perf.CommitTotal) * page_size
    commit_limit = int(perf.CommitLimit) * page_size
    commit_pct = (committed / commit_limit * 100.0) if commit_limit > 0 else 0.0

    return NativeMemoryInfo(
        physical_total_bytes=phys_total,
        physical_available_bytes=phys_avail,
        physical_used_bytes=phys_used,
        physical_utilization_percent=round(phys_pct, 2),
        committed_bytes=committed,
        commit_limit_bytes=commit_limit,
        commit_utilization_percent=round(commit_pct, 2),
        cached_bytes=int(perf.SystemCache) * page_size,
        kernel_paged_bytes=int(perf.KernelPaged) * page_size,
        kernel_nonpaged_bytes=int(perf.KernelNonpaged) * page_size,
        page_size_bytes=page_size,
        process_count=int(perf.ProcessCount),
        thread_count=int(perf.ThreadCount),
        handle_count=int(perf.HandleCount),
    )


def get_drive_type(root_path: str) -> str:
    """Map kernel32.GetDriveTypeW to canonical ZOR Sentinel drive_type enum."""
    drive_type_id = kernel32.GetDriveTypeW(ctypes.c_wchar_p(root_path))
    mapping = {
        2: "removable",
        3: "fixed",
        4: "network",
        5: "cdrom",
        6: "ramdisk",
    }
    return mapping.get(drive_type_id, "unknown")


def get_volume_label_and_fs(root_path: str) -> Dict[str, Optional[str]]:
    """Read Windows volume label and filesystem name safely without WMI subprocesses."""
    vol_buf = ctypes.create_unicode_buffer(261)
    fs_buf = ctypes.create_unicode_buffer(261)
    serial = wintypes.DWORD(0)
    max_comp = wintypes.DWORD(0)
    flags = wintypes.DWORD(0)
    ok = kernel32.GetVolumeInformationW(
        ctypes.c_wchar_p(root_path),
        vol_buf,
        261,
        ctypes.byref(serial),
        ctypes.byref(max_comp),
        ctypes.byref(flags),
        fs_buf,
        261,
    )
    if not ok:
        return {"label": None, "filesystem": None}
    return {
        "label": vol_buf.value or None,
        "filesystem": fs_buf.value or None,
    }


# ---------------------------------------------------------------------------
# Direct Win32 Battery IOCTL reader (SetupAPI + DeviceIoControl)
# ---------------------------------------------------------------------------

class GUID(ctypes.Structure):
    _fields_ = [
        ("Data1", wintypes.DWORD),
        ("Data2", wintypes.WORD),
        ("Data3", wintypes.WORD),
        ("Data4", ctypes.c_ubyte * 8),
    ]


class SP_DEVICE_INTERFACE_DATA(ctypes.Structure):
    _fields_ = [
        ("cbSize", wintypes.DWORD),
        ("InterfaceClassGuid", GUID),
        ("Flags", wintypes.DWORD),
        ("Reserved", ctypes.POINTER(ctypes.c_ulong)),
    ]


class BATTERY_QUERY_INFORMATION(ctypes.Structure):
    _fields_ = [
        ("BatteryTag", wintypes.ULONG),
        ("InformationLevel", ctypes.c_int),
        ("AtRate", wintypes.LONG),
    ]


class BATTERY_INFORMATION(ctypes.Structure):
    _fields_ = [
        ("Capabilities", wintypes.ULONG),
        ("Technology", ctypes.c_ubyte),
        ("Reserved", ctypes.c_ubyte * 3),
        ("Chemistry", ctypes.c_char * 4),
        ("DesignedCapacity", wintypes.ULONG),
        ("FullChargedCapacity", wintypes.ULONG),
        ("DefaultAlert1", wintypes.ULONG),
        ("DefaultAlert2", wintypes.ULONG),
        ("CriticalBias", wintypes.ULONG),
        ("CycleCount", wintypes.ULONG),
    ]


class BATTERY_WAIT_STATUS(ctypes.Structure):
    _fields_ = [
        ("BatteryTag", wintypes.ULONG),
        ("Timeout", wintypes.ULONG),
        ("PowerState", wintypes.ULONG),
        ("LowCapacity", wintypes.ULONG),
        ("HighCapacity", wintypes.ULONG),
    ]


class BATTERY_STATUS(ctypes.Structure):
    _fields_ = [
        ("PowerState", wintypes.ULONG),
        ("Capacity", wintypes.ULONG),
        ("Voltage", wintypes.ULONG),
        ("Rate", wintypes.LONG),
    ]


GUID_DEVINTERFACE_BATTERY = GUID(
    0x72631E54,
    0x78A4,
    0x11D0,
    (ctypes.c_ubyte * 8)(0xBC, 0xF7, 0x00, 0xAA, 0x00, 0xB7, 0xB3, 0x2A),
)

DIGCF_PRESENT = 0x00000002
DIGCF_DEVICEINTERFACE = 0x00000010
GENERIC_READ = 0x80000000
GENERIC_WRITE = 0x40000000
FILE_SHARE_READ = 0x00000001
FILE_SHARE_WRITE = 0x00000002
OPEN_EXISTING = 0x00000003
INVALID_HANDLE_VALUE = ctypes.c_void_p(-1).value

IOCTL_BATTERY_QUERY_TAG = 0x00294040
IOCTL_BATTERY_QUERY_INFORMATION = 0x00294044
IOCTL_BATTERY_QUERY_STATUS = 0x0029404C

BATTERY_POWER_ON_LINE = 0x00000001
BATTERY_DISCHARGING = 0x00000002
BATTERY_CHARGING = 0x00000004
BATTERY_CRITICAL = 0x00000008
BATTERY_UNKNOWN_CAPACITY = 0xFFFFFFFF
BATTERY_UNKNOWN_VOLTAGE = 0xFFFFFFFF
BATTERY_UNKNOWN_RATE = -2147483648  # 0x80000000 signed
BATTERY_UNKNOWN_TIME = 0xFFFFFFFF


@dataclass
class NativeBatterySample:
    device_name: Optional[str]
    chemistry: Optional[str]
    design_capacity_mwh: Optional[int]
    full_charge_capacity_mwh: Optional[int]
    remaining_capacity_mwh: Optional[int]
    cycle_count: Optional[int]
    voltage_mv: Optional[int]
    rate_mw: Optional[int]
    power_state_flags: int
    estimated_time_seconds: Optional[int]


def _setupapi_configure() -> None:
    setupapi.SetupDiGetClassDevsW.restype = ctypes.c_void_p
    setupapi.SetupDiEnumDeviceInterfaces.argtypes = [
        ctypes.c_void_p,
        ctypes.c_void_p,
        ctypes.POINTER(GUID),
        wintypes.DWORD,
        ctypes.POINTER(SP_DEVICE_INTERFACE_DATA),
    ]
    setupapi.SetupDiGetDeviceInterfaceDetailW.argtypes = [
        ctypes.c_void_p,
        ctypes.POINTER(SP_DEVICE_INTERFACE_DATA),
        ctypes.c_void_p,
        wintypes.DWORD,
        ctypes.POINTER(wintypes.DWORD),
        ctypes.c_void_p,
    ]
    kernel32.CreateFileW.restype = ctypes.c_void_p


_setupapi_configure()


def read_battery_ioctl() -> List[NativeBatterySample]:
    """Query native Windows ACPI battery driver via SetupAPI + DeviceIoControl."""
    samples: List[NativeBatterySample] = []
    hdev = setupapi.SetupDiGetClassDevsW(
        ctypes.byref(GUID_DEVINTERFACE_BATTERY),
        None,
        None,
        DIGCF_PRESENT | DIGCF_DEVICEINTERFACE,
    )
    if not hdev or hdev == INVALID_HANDLE_VALUE:
        return samples

    try:
        idx = 0
        while True:
            if_data = SP_DEVICE_INTERFACE_DATA()
            if_data.cbSize = ctypes.sizeof(SP_DEVICE_INTERFACE_DATA)
            if not setupapi.SetupDiEnumDeviceInterfaces(
                hdev, None, ctypes.byref(GUID_DEVINTERFACE_BATTERY), idx, ctypes.byref(if_data)
            ):
                break
            idx += 1

            req_size = wintypes.DWORD(0)
            setupapi.SetupDiGetDeviceInterfaceDetailW(
                hdev, ctypes.byref(if_data), None, 0, ctypes.byref(req_size), None
            )
            if req_size.value == 0:
                continue

            buf = ctypes.create_string_buffer(req_size.value)
            # SP_DEVICE_INTERFACE_DETAIL_DATA_W: cbSize = 8 on 64-bit, 6 on 32-bit
            cb_size = 8 if ctypes.sizeof(ctypes.c_void_p) == 8 else 6
            ctypes.memmove(buf, ctypes.byref(wintypes.DWORD(cb_size)), 4)
            if not setupapi.SetupDiGetDeviceInterfaceDetailW(
                hdev, ctypes.byref(if_data), buf, req_size.value, None, None
            ):
                continue

            device_path = ctypes.wstring_at(ctypes.addressof(buf) + 4)
            handle = kernel32.CreateFileW(
                device_path,
                GENERIC_READ | GENERIC_WRITE,
                FILE_SHARE_READ | FILE_SHARE_WRITE,
                None,
                OPEN_EXISTING,
                0,
                None,
            )
            if not handle or handle == INVALID_HANDLE_VALUE:
                continue

            try:
                wait_timeout = wintypes.ULONG(0)
                tag = wintypes.ULONG(0)
                bytes_ret = wintypes.DWORD(0)
                if not kernel32.DeviceIoControl(
                    ctypes.c_void_p(handle),
                    IOCTL_BATTERY_QUERY_TAG,
                    ctypes.byref(wait_timeout),
                    ctypes.sizeof(wait_timeout),
                    ctypes.byref(tag),
                    ctypes.sizeof(tag),
                    ctypes.byref(bytes_ret),
                    None,
                ) or tag.value == 0:
                    continue

                bqi = BATTERY_QUERY_INFORMATION(BatteryTag=tag.value, InformationLevel=0, AtRate=0)
                info = BATTERY_INFORMATION()
                if not kernel32.DeviceIoControl(
                    ctypes.c_void_p(handle),
                    IOCTL_BATTERY_QUERY_INFORMATION,
                    ctypes.byref(bqi),
                    ctypes.sizeof(bqi),
                    ctypes.byref(info),
                    ctypes.sizeof(info),
                    ctypes.byref(bytes_ret),
                    None,
                ):
                    continue

                # Device name (InformationLevel = 4 -> BatteryDeviceName)
                name_buf = ctypes.create_unicode_buffer(256)
                bqi_name = BATTERY_QUERY_INFORMATION(BatteryTag=tag.value, InformationLevel=4, AtRate=0)
                dev_name: Optional[str] = None
                if kernel32.DeviceIoControl(
                    ctypes.c_void_p(handle),
                    IOCTL_BATTERY_QUERY_INFORMATION,
                    ctypes.byref(bqi_name),
                    ctypes.sizeof(bqi_name),
                    name_buf,
                    ctypes.sizeof(name_buf),
                    ctypes.byref(bytes_ret),
                    None,
                ):
                    dev_name = name_buf.value.strip() or None

                bws = BATTERY_WAIT_STATUS(BatteryTag=tag.value, Timeout=0, PowerState=0, LowCapacity=0, HighCapacity=0)
                status = BATTERY_STATUS()
                if not kernel32.DeviceIoControl(
                    ctypes.c_void_p(handle),
                    IOCTL_BATTERY_QUERY_STATUS,
                    ctypes.byref(bws),
                    ctypes.sizeof(bws),
                    ctypes.byref(status),
                    ctypes.sizeof(status),
                    ctypes.byref(bytes_ret),
                    None,
                ):
                    continue

                # Estimated time (InformationLevel = 3 -> BatteryEstimatedTime)
                est_time = wintypes.ULONG(BATTERY_UNKNOWN_TIME)
                bqi_est = BATTERY_QUERY_INFORMATION(
                    BatteryTag=tag.value,
                    InformationLevel=3,
                    AtRate=status.Rate if status.Rate != BATTERY_UNKNOWN_RATE else 0,
                )
                kernel32.DeviceIoControl(
                    ctypes.c_void_p(handle),
                    IOCTL_BATTERY_QUERY_INFORMATION,
                    ctypes.byref(bqi_est),
                    ctypes.sizeof(bqi_est),
                    ctypes.byref(est_time),
                    ctypes.sizeof(est_time),
                    ctypes.byref(bytes_ret),
                    None,
                )

                chem_raw = bytes(info.Chemistry).decode("ascii", errors="ignore").strip("\x00 ")
                samples.append(
                    NativeBatterySample(
                        device_name=dev_name,
                        chemistry=chem_raw or None,
                        design_capacity_mwh=int(info.DesignedCapacity) if info.DesignedCapacity not in (0, BATTERY_UNKNOWN_CAPACITY) else None,
                        full_charge_capacity_mwh=int(info.FullChargedCapacity) if info.FullChargedCapacity not in (0, BATTERY_UNKNOWN_CAPACITY) else None,
                        remaining_capacity_mwh=int(status.Capacity) if status.Capacity != BATTERY_UNKNOWN_CAPACITY else None,
                        cycle_count=int(info.CycleCount),
                        voltage_mv=int(status.Voltage) if status.Voltage not in (0, BATTERY_UNKNOWN_VOLTAGE) else None,
                        rate_mw=int(status.Rate) if status.Rate != BATTERY_UNKNOWN_RATE else None,
                        power_state_flags=int(status.PowerState),
                        estimated_time_seconds=int(est_time.value) if est_time.value != BATTERY_UNKNOWN_TIME else None,
                    )
                )
            finally:
                kernel32.CloseHandle(ctypes.c_void_p(handle))
    finally:
        setupapi.SetupDiDestroyDeviceInfoList(ctypes.c_void_p(hdev))

    return samples


class _STORAGE_PROPERTY_QUERY(ctypes.Structure):
    _fields_ = [
        ("PropertyId", ctypes.c_uint32),
        ("QueryType", ctypes.c_uint32),
        ("AdditionalParameters", ctypes.c_ubyte * 1),
    ]


IOCTL_STORAGE_QUERY_PROPERTY = 0x002D1400
STORAGE_DEVICE_TEMPERATURE_PROPERTY = 51


def get_physical_disk_temperature_ioctl(disk_index: int) -> Optional[Dict[str, float]]:
    """Query NVMe/storage temperature non-elevated via IOCTL_STORAGE_QUERY_PROPERTY (PropertyId=51)."""
    path = f"\\\\.\\PhysicalDrive{disk_index}"
    handle = kernel32.CreateFileW(
        path,
        0,  # FILE_ANY_ACCESS allows metadata/temperature query without admin
        FILE_SHARE_READ | FILE_SHARE_WRITE,
        None,
        OPEN_EXISTING,
        0,
        None,
    )
    if handle is None or handle == INVALID_HANDLE_VALUE:
        return None
    try:
        query = _STORAGE_PROPERTY_QUERY(PropertyId=STORAGE_DEVICE_TEMPERATURE_PROPERTY, QueryType=0)
        buf = (ctypes.c_ubyte * 512)()
        bytes_ret = wintypes.DWORD(0)
        ok = kernel32.DeviceIoControl(
            ctypes.c_void_p(handle),
            IOCTL_STORAGE_QUERY_PROPERTY,
            ctypes.byref(query),
            ctypes.sizeof(query),
            buf,
            len(buf),
            ctypes.byref(bytes_ret),
            None,
        )
        if not ok or bytes_ret.value < 40:
            return None
        raw = bytes(buf[: bytes_ret.value])
        _ver, _size, crit, warn, info_count = struct.unpack_from("<IIhhH", raw, 0)
        if info_count <= 0:
            return None
        temps: List[float] = []
        for idx in range(min(info_count, 8)):
            offset = 24 + idx * 16
            if offset + 8 > len(raw):
                break
            _s_idx, temp_c, _over, _under = struct.unpack_from("<Hhhh", raw, offset)
            if -40 <= temp_c <= 130 and temp_c != 0:
                temps.append(float(temp_c))
        if not temps:
            return None
        out: Dict[str, float] = {"temperature_c": max(temps)}
        if 20 <= warn <= 130:
            out["warning_c"] = float(warn)
        if 20 <= crit <= 140:
            out["critical_c"] = float(crit)
        return out
    except Exception:
        return None
    finally:
        kernel32.CloseHandle(ctypes.c_void_p(handle))


class _WLAN_INTERFACE_INFO(ctypes.Structure):
    _fields_ = [
        ("InterfaceGuid", GUID),
        ("strInterfaceDescription", ctypes.c_wchar * 256),
        ("isState", ctypes.c_uint32),
    ]


class _WLAN_INTERFACE_INFO_LIST(ctypes.Structure):
    _fields_ = [
        ("dwNumberOfItems", wintypes.DWORD),
        ("dwIndex", wintypes.DWORD),
        ("InterfaceInfo", _WLAN_INTERFACE_INFO * 1),
    ]


class _WLAN_ASSOCIATION_ATTRIBUTES(ctypes.Structure):
    _fields_ = [
        ("dot11Ssid_len", ctypes.c_uint32),
        ("dot11Ssid", ctypes.c_ubyte * 32),
        ("dot11BssType", ctypes.c_uint32),
        ("dot11Bssid", ctypes.c_ubyte * 6),
        ("dot11PhyType", ctypes.c_uint32),
        ("uDot11PhyIndex", ctypes.c_uint32),
        ("wlanSignalQuality", ctypes.c_uint32),
        ("ulRxRate", ctypes.c_uint32),
        ("ulTxRate", ctypes.c_uint32),
    ]


class _WLAN_CONNECTION_ATTRIBUTES(ctypes.Structure):
    _fields_ = [
        ("isState", ctypes.c_uint32),
        ("wlanConnectionMode", ctypes.c_uint32),
        ("strProfileName", ctypes.c_wchar * 256),
        ("wlanAssociationAttributes", _WLAN_ASSOCIATION_ATTRIBUTES),
    ]


def get_wlan_interface_metrics() -> Dict[str, Dict[str, Any]]:
    """Query native Windows WLAN API for connected signal quality (%) and link rates (Mbps)."""
    result: Dict[str, Dict[str, Any]] = {}
    try:
        wlanapi = ctypes.WinDLL("wlanapi")
        wlanapi.WlanOpenHandle.argtypes = [wintypes.DWORD, ctypes.c_void_p, ctypes.POINTER(wintypes.DWORD), ctypes.POINTER(wintypes.HANDLE)]
        wlanapi.WlanOpenHandle.restype = wintypes.DWORD
        wlanapi.WlanEnumInterfaces.argtypes = [wintypes.HANDLE, ctypes.c_void_p, ctypes.POINTER(ctypes.POINTER(_WLAN_INTERFACE_INFO_LIST))]
        wlanapi.WlanEnumInterfaces.restype = wintypes.DWORD
        wlanapi.WlanQueryInterface.argtypes = [
            wintypes.HANDLE,
            ctypes.POINTER(GUID),
            ctypes.c_uint32,
            ctypes.c_void_p,
            ctypes.POINTER(wintypes.DWORD),
            ctypes.POINTER(ctypes.c_void_p),
            ctypes.c_void_p,
        ]
        wlanapi.WlanQueryInterface.restype = wintypes.DWORD
        wlanapi.WlanFreeMemory.argtypes = [ctypes.c_void_p]
        wlanapi.WlanCloseHandle.argtypes = [wintypes.HANDLE, ctypes.c_void_p]
        wlanapi.WlanCloseHandle.restype = wintypes.DWORD

        neg_ver = wintypes.DWORD()
        client = wintypes.HANDLE()
        if wlanapi.WlanOpenHandle(2, None, ctypes.byref(neg_ver), ctypes.byref(client)) != 0:
            return result
        try:
            plist = ctypes.POINTER(_WLAN_INTERFACE_INFO_LIST)()
            if wlanapi.WlanEnumInterfaces(client, None, ctypes.byref(plist)) == 0 and plist:
                try:
                    count = int(plist.contents.dwNumberOfItems)
                    base_ptr = ctypes.addressof(plist.contents.InterfaceInfo)
                    items = (_WLAN_INTERFACE_INFO * count).from_address(base_ptr)
                    for info in items:
                        # isState == 1 -> wlan_interface_state_connected
                        if int(info.isState) != 1:
                            continue
                        data_sz = wintypes.DWORD()
                        pdata = ctypes.c_void_p()
                        # wlan_intf_opcode_current_connection = 7
                        if wlanapi.WlanQueryInterface(client, ctypes.byref(info.InterfaceGuid), 7, None, ctypes.byref(data_sz), ctypes.byref(pdata), None) == 0 and pdata:
                            try:
                                conn = _WLAN_CONNECTION_ATTRIBUTES.from_address(pdata.value)
                                assoc = conn.wlanAssociationAttributes
                                desc = str(info.strInterfaceDescription).strip().lower()
                                rx_mbps = round(float(assoc.ulRxRate) / 1000.0, 2) if assoc.ulRxRate > 0 else None
                                tx_mbps = round(float(assoc.ulTxRate) / 1000.0, 2) if assoc.ulTxRate > 0 else None
                                sig_pct = float(min(100, max(0, int(assoc.wlanSignalQuality))))
                                result[desc] = {
                                    "signal_percent": sig_pct,
                                    "rx_mbps": rx_mbps,
                                    "tx_mbps": tx_mbps,
                                }
                            finally:
                                wlanapi.WlanFreeMemory(pdata)
                finally:
                    wlanapi.WlanFreeMemory(plist)
        finally:
            wlanapi.WlanCloseHandle(client, None)
    except Exception:
        pass
    return result


@dataclass
class DxgiAdapterInfo:
    description: str
    vendor_id: int
    device_id: int
    dedicated_video_memory: int
    dedicated_system_memory: int
    shared_system_memory: int
    luid: str
    is_software: bool


class _LUID(ctypes.Structure):
    _fields_ = [
        ("LowPart", wintypes.DWORD),
        ("HighPart", wintypes.LONG),
    ]


class _DXGI_ADAPTER_DESC1(ctypes.Structure):
    _fields_ = [
        ("Description", wintypes.WCHAR * 128),
        ("VendorId", wintypes.UINT),
        ("DeviceId", wintypes.UINT),
        ("SubSysId", wintypes.UINT),
        ("Revision", wintypes.UINT),
        ("DedicatedVideoMemory", ctypes.c_size_t),
        ("DedicatedSystemMemory", ctypes.c_size_t),
        ("SharedSystemMemory", ctypes.c_size_t),
        ("AdapterLuid", _LUID),
        ("Flags", wintypes.UINT),
    ]


def get_dxgi_adapters() -> List[DxgiAdapterInfo]:
    """Enumerate WDDM graphics adapters via dxgi.dll to obtain exact AdapterLuid and 64-bit VRAM."""
    out: List[DxgiAdapterInfo] = []
    factory = ctypes.c_void_p()
    try:
        dxgi = ctypes.WinDLL("dxgi")
        # IID_IDXGIFactory1: {770aae78-f26f-4dba-a829-253c83d1b387}
        iid_factory1 = GUID(
            0x770AAE78,
            0xF26F,
            0x4DBA,
            (ctypes.c_ubyte * 8)(0xA8, 0x29, 0x25, 0x3C, 0x83, 0xD1, 0xB3, 0x87),
        )
        dxgi.CreateDXGIFactory1.argtypes = [ctypes.POINTER(GUID), ctypes.POINTER(ctypes.c_void_p)]
        dxgi.CreateDXGIFactory1.restype = ctypes.c_long
        if dxgi.CreateDXGIFactory1(ctypes.byref(iid_factory1), ctypes.byref(factory)) != 0 or not factory:
            return out

        vtbl = ctypes.cast(ctypes.cast(factory, ctypes.POINTER(ctypes.c_void_p))[0], ctypes.POINTER(ctypes.c_void_p))
        release_fn = ctypes.WINFUNCTYPE(wintypes.ULONG, ctypes.c_void_p)(vtbl[2])
        enum_adapters1 = ctypes.WINFUNCTYPE(
            ctypes.c_long, ctypes.c_void_p, wintypes.UINT, ctypes.POINTER(ctypes.c_void_p)
        )(vtbl[12])

        try:
            idx = 0
            while idx < 16:
                adapter = ctypes.c_void_p()
                hr = enum_adapters1(factory, idx, ctypes.byref(adapter))
                idx += 1
                if hr != 0 or not adapter:
                    break
                avtbl = ctypes.cast(
                    ctypes.cast(adapter, ctypes.POINTER(ctypes.c_void_p))[0],
                    ctypes.POINTER(ctypes.c_void_p),
                )
                arelease = ctypes.WINFUNCTYPE(wintypes.ULONG, ctypes.c_void_p)(avtbl[2])
                get_desc1 = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, ctypes.POINTER(_DXGI_ADAPTER_DESC1))(avtbl[10])
                try:
                    desc = _DXGI_ADAPTER_DESC1()
                    if get_desc1(adapter, ctypes.byref(desc)) == 0:
                        is_sw = bool(desc.Flags & 2)  # DXGI_ADAPTER_FLAG_SOFTWARE
                        luid_str = f"0x{desc.AdapterLuid.HighPart & 0xFFFFFFFF:08x}_0x{desc.AdapterLuid.LowPart:08x}"
                        out.append(
                            DxgiAdapterInfo(
                                description=str(desc.Description).strip(),
                                vendor_id=int(desc.VendorId),
                                device_id=int(desc.DeviceId),
                                dedicated_video_memory=int(desc.DedicatedVideoMemory),
                                dedicated_system_memory=int(desc.DedicatedSystemMemory),
                                shared_system_memory=int(desc.SharedSystemMemory),
                                luid=luid_str.lower(),
                                is_software=is_sw,
                            )
                        )
                finally:
                    arelease(adapter)
        finally:
            release_fn(factory)
    except Exception:
        pass
    return out


def get_video_memory_registry_map() -> Dict[str, int]:
    """Read 64-bit HardwareInformation.qwMemorySize by display adapter description without waking GPUs."""
    out: Dict[str, int] = {}
    class_path = r"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}"
    try:
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, class_path) as root_key:
            sub_idx = 0
            while True:
                try:
                    sub_name = winreg.EnumKey(root_key, sub_idx)
                    sub_idx += 1
                except OSError:
                    break
                if not sub_name.isdigit():
                    continue
                try:
                    with winreg.OpenKey(root_key, sub_name) as sub_key:
                        desc, _ = winreg.QueryValueEx(sub_key, "DriverDesc")
                        qw_mem = None
                        for val_name in ("HardwareInformation.qwMemorySize", "HardwareInformation.MemorySize"):
                            try:
                                raw, _ = winreg.QueryValueEx(sub_key, val_name)
                                if isinstance(raw, (bytes, bytearray)) and len(raw) >= 4:
                                    val_int = int.from_bytes(raw[:8].ljust(8, b"\x00"), "little", signed=False)
                                    if val_int > 0:
                                        qw_mem = val_int
                                        break
                                elif isinstance(raw, int) and raw > 0:
                                    qw_mem = int(raw)
                                    break
                            except FileNotFoundError:
                                continue
                        if desc and qw_mem and qw_mem > 0:
                            out[str(desc).strip().lower()] = qw_mem
                except OSError:
                    continue
    except OSError:
        pass
    return out
