"""REST API Pydantic request/response models for ZOR Sentinel."""

from __future__ import annotations

from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

from app.models.telemetry import (
    AvailabilityStatus,
    BatteryTelemetry,
    FreshnessState,
    NetworkTelemetry,
    StorageTelemetry,
)


class PaginationMeta(BaseModel):
    page: int = Field(ge=1)
    page_size: int = Field(ge=1, le=200)
    total_items: int = Field(ge=0)
    total_pages: int = Field(ge=1)
    has_next: bool
    has_prev: bool


class ErrorDetail(BaseModel):
    code: str
    message: str
    details: Dict[str, Any] = Field(default_factory=dict)
    request_id: str
    timestamp_utc: str


class ErrorResponse(BaseModel):
    error: ErrorDetail


class HealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    service: str
    api_version: str
    timestamp_utc: str
    uptime_seconds: int = Field(ge=0)
    auth_initialized: bool
    collectors_ready: bool
    freshness: FreshnessState


class AuthStatusResponse(BaseModel):
    initialized: bool
    authenticated: bool
    setup_allowed: bool
    username: Optional[str] = None
    session_expires_at_utc: Optional[str] = None


class AuthSetupRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    username: str = Field(min_length=3, max_length=64, pattern=r"^[a-zA-Z0-9._-]+$")
    password: str = Field(min_length=10, max_length=128)


class AuthLoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=128)


class AuthUserInfo(BaseModel):
    username: str


class AuthSessionResponse(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    csrf_token: str
    expires_at_utc: str
    user: AuthUserInfo


class WsTicketResponse(BaseModel):
    ticket: str
    expires_in_seconds: int
    expires_at_utc: str


class SystemOsInfo(BaseModel):
    name: str
    version: Optional[str] = None
    build: Optional[str] = None
    architecture: Optional[str] = None


class SystemHardwareInfo(BaseModel):
    manufacturer: Optional[str] = None
    model: Optional[str] = None
    bios_version: Optional[str] = None
    bios_manufacturer: Optional[str] = None


class SystemCpuSummary(BaseModel):
    model: Optional[str] = None
    architecture: Optional[str] = None
    physical_cores: Optional[int] = None
    logical_cores: Optional[int] = None
    max_clock_mhz: Optional[float] = None


class SystemGpuSummary(BaseModel):
    id: str
    name: str
    vendor: str
    gpu_type: str
    vram_total_bytes: Optional[int] = None
    driver_version: Optional[str] = None


class SystemMemorySummary(BaseModel):
    total_physical_bytes: Optional[int] = None
    rated_speed_mts: Optional[int] = None
    configured_speed_mts: Optional[int] = None
    slot_count_populated: int = 0


class SystemInfoResponse(BaseModel):
    api_version: str = "1.0.0"
    timestamp_utc: str
    status: AvailabilityStatus
    hostname: str
    os: SystemOsInfo
    hardware: SystemHardwareInfo
    cpu: SystemCpuSummary
    gpus: List[SystemGpuSummary]
    memory: SystemMemorySummary
    boot_time_utc: Optional[str] = None
    uptime_seconds: int = Field(ge=0)
    power_source: Literal["ac", "battery", "unknown"]


class CapabilityFeature(BaseModel):
    supported: bool
    status: Literal["available", "partial", "unavailable"]
    source: Optional[str] = None
    requires_admin: bool = False
    reason: Optional[str] = None


class CapabilitiesResponse(BaseModel):
    api_version: str = "1.0.0"
    timestamp_utc: str
    platform: str
    is_elevated: bool
    features: Dict[str, CapabilityFeature]


class StorageResponse(BaseModel):
    api_version: str = "1.0.0"
    timestamp_utc: str
    sequence: int
    storage: StorageTelemetry


class NetworkConnectionItem(BaseModel):
    protocol: Literal["tcp", "udp"]
    local_address: str
    local_port: int
    remote_address: Optional[str] = None
    remote_port: Optional[int] = None
    state: Optional[str] = None
    pid: Optional[int] = None
    process_name: Optional[str] = None


class NetworkExpandedResponse(BaseModel):
    api_version: str = "1.0.0"
    timestamp_utc: str
    sequence: int
    network: NetworkTelemetry
    connections_pagination: PaginationMeta
    connections: List[NetworkConnectionItem]


class BatteryEventItem(BaseModel):
    timestamp_utc: str
    charge_percent: Optional[float] = None
    ac_connected: Optional[bool] = None
    charging_state: str
    discharge_rate_mw: Optional[int] = None
    charge_rate_mw: Optional[int] = None


class BatteryExpandedResponse(BaseModel):
    api_version: str = "1.0.0"
    timestamp_utc: str
    sequence: int
    battery: BatteryTelemetry
    recent_events: List[BatteryEventItem]


class ProcessItem(BaseModel):
    pid: int
    ppid: Optional[int] = None
    name: str
    exe_path: Optional[str] = None
    username: Optional[str] = None
    status: str
    cpu_percent: Optional[float] = None
    memory_rss_bytes: Optional[int] = None
    memory_private_bytes: Optional[int] = None
    memory_percent: Optional[float] = None
    threads: Optional[int] = None
    handles: Optional[int] = None
    create_time_utc: Optional[str] = None
    create_time_epoch: Optional[float] = None
    gpu_percent: Optional[float] = None
    gpu_vram_bytes: Optional[int] = None
    disk_read_bytes_per_sec: Optional[float] = None
    disk_write_bytes_per_sec: Optional[float] = None
    is_protected: bool = False
    protection_reason: Optional[str] = None


class ProcessSummary(BaseModel):
    total_processes: int = Field(ge=0)
    total_threads: int = Field(ge=0)
    running_processes: int = Field(ge=0)


class ProcessesResponse(BaseModel):
    api_version: str = "1.0.0"
    timestamp_utc: str
    sequence: int
    status: AvailabilityStatus
    source: str
    summary: ProcessSummary
    pagination: PaginationMeta
    items: List[ProcessItem]


class WindowsServiceItem(BaseModel):
    name: str
    display_name: str
    status: str
    start_type: str
    pid: Optional[int] = None
    bin_path: Optional[str] = None
    username: Optional[str] = None
    description: Optional[str] = None


class ServicesSummary(BaseModel):
    total: int = Field(ge=0)
    running: int = Field(ge=0)
    stopped: int = Field(ge=0)


class ServicesResponse(BaseModel):
    api_version: str = "1.0.0"
    timestamp_utc: str
    status: AvailabilityStatus
    source: str
    summary: ServicesSummary
    pagination: PaginationMeta
    items: List[WindowsServiceItem]


class StartupItem(BaseModel):
    id: str
    name: str
    command: str
    executable_path: Optional[str] = None
    location: str
    scope: Literal["user", "machine"]
    publisher: Optional[str] = None
    enabled: bool


class StartupResponse(BaseModel):
    api_version: str = "1.0.0"
    timestamp_utc: str
    status: AvailabilityStatus
    source: str
    items: List[StartupItem]


class HistoryMetricAggregate(BaseModel):
    min: Optional[float] = None
    max: Optional[float] = None
    avg: Optional[float] = None
    latest: Optional[float] = None
    peak_at_utc: Optional[str] = None
    unit: str


class HistoryPoint(BaseModel):
    timestamp_utc: str
    cpu_util_avg: Optional[float] = None
    cpu_util_max: Optional[float] = None
    cpu_temp_avg: Optional[float] = None
    cpu_temp_max: Optional[float] = None
    gpu_util_avg: Optional[float] = None
    gpu_temp_avg: Optional[float] = None
    mem_util_avg: Optional[float] = None
    commit_util_avg: Optional[float] = None
    disk_read_bps_avg: Optional[float] = None
    disk_write_bps_avg: Optional[float] = None
    net_up_bps_avg: Optional[float] = None
    net_down_bps_avg: Optional[float] = None
    battery_percent_avg: Optional[float] = None


class HistoryResponse(BaseModel):
    api_version: str = "1.0.0"
    from_utc: str
    to_utc: str
    resolution_used: Literal["1s", "10s", "1m"]
    point_count: int = Field(ge=0)
    retention_days: int = Field(ge=1)
    aggregates: Dict[str, HistoryMetricAggregate]
    points: List[HistoryPoint]


class AlertItem(BaseModel):
    id: str
    rule_id: str
    title: str
    severity: Literal["warning", "critical"]
    state: Literal["active", "acknowledged", "resolved"]
    metric_name: str
    current_value: Optional[float] = None
    threshold_value: Optional[float] = None
    unit: Optional[str] = None
    explanation: str
    triggered_at_utc: str
    last_seen_at_utc: str
    acknowledged_at_utc: Optional[str] = None
    acknowledged_by: Optional[str] = None
    acknowledgement_note: Optional[str] = None
    resolved_at_utc: Optional[str] = None


class AlertsResponse(BaseModel):
    api_version: str = "1.0.0"
    timestamp_utc: str
    pagination: PaginationMeta
    items: List[AlertItem]


class AlertAcknowledgeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    note: Optional[str] = Field(default=None, max_length=500)


class AlertRuleSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: bool = True
    warning_threshold: Optional[float] = None
    critical_threshold: Optional[float] = None
    hysteresis: float = Field(default=3.0, ge=0.0, le=50.0)
    min_duration_seconds: int = Field(default=10, ge=0, le=3600)
    cooldown_seconds: int = Field(default=120, ge=0, le=86400)


class UserConfigurableSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    retention_days: int = Field(default=30, ge=1, le=365)
    fast_interval_ms: int = Field(default=1000, ge=500, le=10000)
    processes_interval_ms: int = Field(default=3000, ge=1000, le=30000)
    battery_interval_ms: int = Field(default=5000, ge=2000, le=60000)
    alert_rules: Dict[str, AlertRuleSettings] = Field(default_factory=dict)


class UserSettingsPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    retention_days: Optional[int] = Field(default=None, ge=1, le=365)
    fast_interval_ms: Optional[int] = Field(default=None, ge=500, le=10000)
    processes_interval_ms: Optional[int] = Field(default=None, ge=1000, le=30000)
    battery_interval_ms: Optional[int] = Field(default=None, ge=2000, le=60000)
    alert_rules: Optional[Dict[str, AlertRuleSettings]] = None


class SettingsResponse(BaseModel):
    api_version: str = "1.0.0"
    timestamp_utc: str
    settings: UserConfigurableSettings


class AuditLogItem(BaseModel):
    id: int
    timestamp_utc: str
    actor: Optional[str] = None
    client_ip: Optional[str] = None
    action: str
    target: Optional[str] = None
    outcome: Literal["success", "denied", "failed"]
    details: Dict[str, Any] = Field(default_factory=dict)


class AuditResponse(BaseModel):
    api_version: str = "1.0.0"
    timestamp_utc: str
    pagination: PaginationMeta
    items: List[AuditLogItem]


class CommandChallengeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal["process_terminate", "system_shutdown", "system_restart"]
    target: Dict[str, Any] = Field(default_factory=dict)


class CommandChallengeResponse(BaseModel):
    confirmation_token: str
    action: Literal["process_terminate", "system_shutdown", "system_restart"]
    target: Dict[str, Any]
    expires_at_utc: str
    ttl_seconds: int
    warning: str


class ProcessTerminateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    confirm: Literal[True]
    confirmation_token: str = Field(min_length=16, max_length=256)
    expected_create_time: float = Field(gt=0)
    force: bool = False
    reason: Optional[str] = Field(default=None, max_length=300)


class ProcessTerminateResponse(BaseModel):
    status: Literal["terminated"]
    pid: int
    process_name: str
    verified_exited: bool
    timestamp_utc: str


class SystemPowerRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    confirm: Literal[True]
    confirmation_token: str = Field(min_length=16, max_length=256)
    delay_seconds: int = Field(default=5, ge=0, le=300)
    force: bool = False
    reason: Optional[str] = Field(default=None, max_length=300)


class SystemPowerResponse(BaseModel):
    status: Literal["scheduled"]
    action: Literal["shutdown", "restart"]
    delay_seconds: int
    timestamp_utc: str
