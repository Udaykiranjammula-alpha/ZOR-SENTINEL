"""Strict Pydantic v2 models matching shared/telemetry.schema.json v1.0.0."""

from __future__ import annotations

from typing import Dict, List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field


AvailabilityStatus = Literal["ok", "partial", "unavailable", "stale", "error", "not_present", "sleeping"]
FreshnessState = Literal["live", "stale", "degraded", "initializing"]


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class HostSummary(StrictModel):
    hostname: str
    os: str


class CollectorMeta(StrictModel):
    status: AvailabilityStatus
    source: str
    updated_at_utc: Optional[str] = None
    age_ms: Optional[int] = Field(default=None, ge=0)
    sample_interval_ms: int = Field(ge=250)
    error: Optional[str] = None


class CpuSources(StrictModel):
    utilization: Optional[str] = None
    frequency: Optional[str] = None
    temperature: Optional[str] = None
    power: Optional[str] = None


class CpuTimesSeconds(StrictModel):
    user: float = Field(ge=0)
    system: float = Field(ge=0)
    idle: float = Field(ge=0)
    interrupt: Optional[float] = Field(default=None, ge=0)
    dpc: Optional[float] = Field(default=None, ge=0)


class CpuTelemetry(StrictModel):
    status: AvailabilityStatus
    source: str
    sources: CpuSources
    model: Optional[str] = None
    architecture: Optional[str] = None
    physical_cores: Optional[int] = Field(default=None, ge=1)
    logical_cores: Optional[int] = Field(default=None, ge=1)
    utilization_total_percent: Optional[float] = Field(default=None, ge=0, le=100)
    utilization_user_percent: Optional[float] = Field(default=None, ge=0, le=100)
    utilization_system_percent: Optional[float] = Field(default=None, ge=0, le=100)
    utilization_idle_percent: Optional[float] = Field(default=None, ge=0, le=100)
    per_core_utilization_percent: List[Optional[float]] = Field(default_factory=list)
    frequency_current_mhz: Optional[float] = Field(default=None, ge=0)
    frequency_min_mhz: Optional[float] = Field(default=None, ge=0)
    frequency_max_mhz: Optional[float] = Field(default=None, ge=0)
    per_core_frequency_mhz: Optional[List[Optional[float]]] = None
    temperature_package_c: Optional[float] = None
    temperature_c: Optional[float] = None
    power_package_w: Optional[float] = Field(default=None, ge=0)
    thermal_throttling: Optional[bool] = None
    throttle_reasons: Optional[List[str]] = None
    context_switches_per_sec: Optional[float] = Field(default=None, ge=0)
    interrupts_per_sec: Optional[float] = Field(default=None, ge=0)
    cpu_times_seconds: Optional[CpuTimesSeconds] = None


class MemoryModule(StrictModel):
    slot: Optional[str] = None
    manufacturer: Optional[str] = None
    part_number: Optional[str] = None
    capacity_bytes: Optional[int] = Field(default=None, ge=0)
    rated_speed_mts: Optional[int] = Field(default=None, ge=0)
    configured_speed_mts: Optional[int] = Field(default=None, ge=0)
    form_factor: Optional[str] = None
    memory_type: Optional[str] = None


class MemoryTelemetry(StrictModel):
    status: AvailabilityStatus
    source: str
    physical_total_bytes: Optional[int] = Field(default=None, ge=0)
    physical_used_bytes: Optional[int] = Field(default=None, ge=0)
    physical_available_bytes: Optional[int] = Field(default=None, ge=0)
    physical_utilization_percent: Optional[float] = Field(default=None, ge=0, le=100)
    committed_bytes: Optional[int] = Field(default=None, ge=0)
    commit_limit_bytes: Optional[int] = Field(default=None, ge=0)
    commit_utilization_percent: Optional[float] = Field(default=None, ge=0, le=100)
    pagefile_total_bytes: Optional[int] = Field(default=None, ge=0)
    pagefile_used_bytes: Optional[int] = Field(default=None, ge=0)
    pagefile_utilization_percent: Optional[float] = Field(default=None, ge=0, le=100)
    cached_bytes: Optional[int] = Field(default=None, ge=0)
    kernel_paged_bytes: Optional[int] = Field(default=None, ge=0)
    kernel_nonpaged_bytes: Optional[int] = Field(default=None, ge=0)
    pressure_level: Literal["normal", "elevated", "high", "critical", "unknown"]
    pressure_reason: Optional[str] = None
    configured_speed_mts: Optional[int] = Field(default=None, ge=0)
    rated_speed_mts: Optional[int] = Field(default=None, ge=0)
    modules: List[MemoryModule] = Field(default_factory=list)


class GpuProcessItem(StrictModel):
    pid: int = Field(ge=0)
    name: Optional[str] = None
    used_vram_bytes: Optional[int] = Field(default=None, ge=0)
    type: Optional[str] = None


class GpuTelemetry(StrictModel):
    id: str
    index: int = Field(ge=0)
    name: str
    vendor: Literal["nvidia", "amd", "intel", "microsoft", "other"]
    gpu_type: Literal["dedicated", "integrated", "virtual", "unknown"]
    status: AvailabilityStatus
    power_state: Literal["active", "low_power", "sleeping", "unknown"]
    pstate: Optional[str] = None
    driver_version: Optional[str] = None
    bus_id: Optional[str] = None
    source: str
    utilization_gpu_percent: Optional[float] = Field(default=None, ge=0, le=100)
    utilization_memory_controller_percent: Optional[float] = Field(default=None, ge=0, le=100)
    utilization_3d_percent: Optional[float] = Field(default=None, ge=0, le=100)
    utilization_video_decode_percent: Optional[float] = Field(default=None, ge=0, le=100)
    utilization_video_encode_percent: Optional[float] = Field(default=None, ge=0, le=100)
    vram_total_bytes: Optional[int] = Field(default=None, ge=0)
    vram_used_bytes: Optional[int] = Field(default=None, ge=0)
    vram_available_bytes: Optional[int] = Field(default=None, ge=0)
    vram_utilization_percent: Optional[float] = Field(default=None, ge=0, le=100)
    shared_memory_used_bytes: Optional[int] = Field(default=None, ge=0)
    temperature_c: Optional[float] = None
    clock_graphics_mhz: Optional[float] = Field(default=None, ge=0)
    clock_memory_mhz: Optional[float] = Field(default=None, ge=0)
    clock_graphics_max_mhz: Optional[float] = Field(default=None, ge=0)
    clock_memory_max_mhz: Optional[float] = Field(default=None, ge=0)
    power_draw_w: Optional[float] = Field(default=None, ge=0)
    power_limit_w: Optional[float] = Field(default=None, ge=0)
    power_default_limit_w: Optional[float] = Field(default=None, ge=0)
    fan_speed_percent: Optional[float] = Field(default=None, ge=0, le=100)
    fan_speed_rpm: Optional[float] = Field(default=None, ge=0)
    thermal_throttling: Optional[bool] = None
    power_throttling: Optional[bool] = None
    throttle_reasons: Optional[List[str]] = None
    processes: Optional[List[GpuProcessItem]] = None


class SmartSummary(StrictModel):
    wear_level_percent: Optional[float] = Field(default=None, ge=0, le=100)
    power_on_hours: Optional[int] = Field(default=None, ge=0)
    read_errors: Optional[int] = Field(default=None, ge=0)
    write_errors: Optional[int] = Field(default=None, ge=0)
    unsafe_shutdowns: Optional[int] = Field(default=None, ge=0)
    available_spare_percent: Optional[float] = Field(default=None, ge=0, le=100)
    source: Optional[str] = None


class PhysicalDiskItem(StrictModel):
    disk_id: str
    model: str
    media_type: Literal["SSD", "HDD", "NVMe", "Removable", "Unknown"]
    bus_type: Optional[str] = None
    size_bytes: Optional[int] = Field(default=None, ge=0)
    read_bytes_per_sec: Optional[float] = Field(default=None, ge=0)
    write_bytes_per_sec: Optional[float] = Field(default=None, ge=0)
    read_iops: Optional[float] = Field(default=None, ge=0)
    write_iops: Optional[float] = Field(default=None, ge=0)
    active_time_percent: Optional[float] = Field(default=None, ge=0, le=100)
    queue_length: Optional[float] = Field(default=None, ge=0)
    temperature_c: Optional[float] = None
    health_status: Literal["healthy", "warning", "unhealthy", "unavailable"]
    smart_available: bool
    smart_summary: Optional[SmartSummary] = None
    drive_letters: List[str] = Field(default_factory=list)


class LogicalVolumeItem(StrictModel):
    id: str
    drive_letter: Optional[str] = None
    mount_point: str
    label: Optional[str] = None
    filesystem: Optional[str] = None
    drive_type: Literal["fixed", "removable", "network", "virtual", "cdrom", "ramdisk", "unknown"]
    total_bytes: Optional[int] = Field(default=None, ge=0)
    used_bytes: Optional[int] = Field(default=None, ge=0)
    available_bytes: Optional[int] = Field(default=None, ge=0)
    utilization_percent: Optional[float] = Field(default=None, ge=0, le=100)
    is_accessible: bool
    error: Optional[str] = None
    read_bytes_per_sec: Optional[float] = Field(default=None, ge=0)
    write_bytes_per_sec: Optional[float] = Field(default=None, ge=0)
    temperature_c: Optional[float] = None
    health_status: Optional[Literal["healthy", "warning", "unhealthy", "unavailable"]] = None


class StorageTelemetry(StrictModel):
    status: AvailabilityStatus
    source: str
    total_read_bytes_per_sec: Optional[float] = Field(default=None, ge=0)
    total_write_bytes_per_sec: Optional[float] = Field(default=None, ge=0)
    physical_disks: List[PhysicalDiskItem] = Field(default_factory=list)
    volumes: List[LogicalVolumeItem] = Field(default_factory=list)


class NetworkInterfaceItem(StrictModel):
    name: str
    description: Optional[str] = None
    interface_type: Literal["wifi", "ethernet", "vpn", "virtual", "bluetooth", "loopback", "other"]
    status: Literal["up", "down", "disconnected", "not_present", "unknown"]
    is_virtual: bool
    ipv4_addresses: List[str] = Field(default_factory=list)
    ipv6_addresses: List[str] = Field(default_factory=list)
    link_speed_mbps: Optional[float] = Field(default=None, ge=0)
    upload_bytes_per_sec: Optional[float] = Field(default=None, ge=0)
    download_bytes_per_sec: Optional[float] = Field(default=None, ge=0)
    bytes_sent: Optional[int] = Field(default=None, ge=0)
    bytes_received: Optional[int] = Field(default=None, ge=0)
    packets_sent: Optional[int] = Field(default=None, ge=0)
    packets_received: Optional[int] = Field(default=None, ge=0)
    errors_in: Optional[int] = Field(default=None, ge=0)
    errors_out: Optional[int] = Field(default=None, ge=0)
    drops_in: Optional[int] = Field(default=None, ge=0)
    drops_out: Optional[int] = Field(default=None, ge=0)
    signal_quality_percent: Optional[float] = Field(default=None, ge=0, le=100)


class NetworkTelemetry(StrictModel):
    status: AvailabilityStatus
    source: str
    total_upload_bytes_per_sec: Optional[float] = Field(default=None, ge=0)
    total_download_bytes_per_sec: Optional[float] = Field(default=None, ge=0)
    total_bytes_sent: Optional[int] = Field(default=None, ge=0)
    total_bytes_received: Optional[int] = Field(default=None, ge=0)
    active_interface_count: int = Field(ge=0)
    interfaces: List[NetworkInterfaceItem] = Field(default_factory=list)


class SensorItem(StrictModel):
    id: str
    name: str
    hardware: str
    hardware_type: Literal["cpu", "gpu", "motherboard", "storage", "memory", "network", "battery", "acpi", "other"]
    category: Literal["temperature", "fan", "voltage", "power", "clock", "load", "throughput", "other"]
    value: Optional[float] = None
    unit: str
    min_observed: Optional[float] = None
    max_observed: Optional[float] = None
    source: str
    status: AvailabilityStatus
    requires_admin: bool
    critical_c: Optional[float] = None


class ThermalsSummary(StrictModel):
    cpu_package_c: Optional[float] = None
    gpu_c: Optional[float] = None
    storage_max_c: Optional[float] = None
    motherboard_c: Optional[float] = None
    acpi_thermal_zone_c: Optional[float] = None
    fan_max_rpm: Optional[float] = Field(default=None, ge=0)


class ThermalsTelemetry(StrictModel):
    status: AvailabilityStatus
    source: str
    lhm_available: bool
    lhm_elevated: bool
    lhm_error: Optional[str] = None
    summary: ThermalsSummary
    sensors: List[SensorItem] = Field(default_factory=list)


class BatteryTelemetry(StrictModel):
    present: bool
    status: AvailabilityStatus
    source: str
    charge_percent: Optional[float] = Field(default=None, ge=0, le=100)
    charge_percent_source: Optional[Literal["measured", "os_estimate"]] = None
    ac_connected: Optional[bool] = None
    charging_state: Literal["charging", "discharging", "ac_idle", "full", "critical", "unknown", "not_present"]
    estimated_runtime_seconds: Optional[int] = Field(default=None, ge=0)
    estimated_runtime_is_estimate: bool = True
    design_capacity_mwh: Optional[int] = Field(default=None, ge=0)
    full_charge_capacity_mwh: Optional[int] = Field(default=None, ge=0)
    remaining_capacity_mwh: Optional[int] = Field(default=None, ge=0)
    wear_percent: Optional[float] = Field(default=None, ge=0, le=100)
    health_percent: Optional[float] = Field(default=None, ge=0, le=100)
    cycle_count: Optional[int] = Field(default=None, ge=0)
    cycle_count_reported: bool = False
    voltage_mv: Optional[int] = Field(default=None, ge=0)
    charge_rate_mw: Optional[int] = Field(default=None, ge=0)
    discharge_rate_mw: Optional[int] = Field(default=None, ge=0)
    chemistry: Optional[str] = None
    battery_name: Optional[str] = None


class AlertSummaryItem(StrictModel):
    id: str
    rule_id: str
    title: str
    severity: Literal["warning", "critical"]
    state: Literal["active", "acknowledged", "resolved"]
    triggered_at_utc: str


class AlertsSummary(StrictModel):
    active_count: int = Field(ge=0)
    critical_count: int = Field(ge=0)
    warning_count: int = Field(ge=0)
    latest_active: List[AlertSummaryItem] = Field(default_factory=list)


class TelemetrySnapshot(StrictModel):
    schema_version: Literal["1.0.0"] = "1.0.0"
    api_version: str = "1.0.0"
    sequence: int = Field(ge=0)
    timestamp_utc: str
    freshness: FreshnessState
    stale_after_ms: int = Field(ge=1000)
    host: HostSummary
    collectors: Dict[str, CollectorMeta]
    cpu: CpuTelemetry
    memory: MemoryTelemetry
    gpus: List[GpuTelemetry]
    storage: StorageTelemetry
    network: NetworkTelemetry
    thermals: ThermalsTelemetry
    battery: BatteryTelemetry
    alerts_summary: AlertsSummary
