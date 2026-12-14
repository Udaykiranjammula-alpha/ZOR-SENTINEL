/**
 * Fixtures that match the agent's snake_case telemetry contract.
 * Shared by the Vitest normalisation tests and the Playwright stub agent.
 */

export const SNAPSHOT = {
  schema_version: '1.0',
  api_version: '1.0.0',
  timestamp_utc: '2026-12-14T08:00:00.000Z',
  sequence: 42,
  freshness: 'live',
  host: {
    hostname: 'uday',
    os: 'Windows 11',
    os_version: '10.0.26100',
    arch: 'AMD64',
    uptime_seconds: 3600,
    boot_time_utc: '2026-12-14T07:00:00.000Z',
  },
  cpu: {
    model: 'AMD Ryzen 7 7435HS',
    architecture: 'AMD64',
    physical_cores: 8,
    logical_cores: 16,
    utilization_total_percent: 37.5,
    utilization_user_percent: 20,
    utilization_system_percent: 17.5,
    utilization_idle_percent: 62.5,
    frequency_current_mhz: 2900,
    process_count: 335,
    thread_count: 6500,
    handle_count: 300000,
    per_core_utilization_percent: [
      12.5, 50, 8.4, 22.1, 16.7, 41.2, 5.5, 33.3, 28.4, 9.9, 18.2, 47.6, 31.5, 12.8, 24.9, 38.6,
    ],
  },
  gpus: [
    {
      name: 'NVIDIA GeForce RTX 3050',
      vendor: 'NVIDIA',
      gpu_type: 'dedicated',
      driver_version: '32.0.15.7283',
      utilization_gpu_percent: 21,
      vram_used_bytes: 2147483648,
      vram_total_bytes: 6442450944,
      temperature_c: 57,
    },
  ],
  memory: {
    physical_total_bytes: 16965099520,
    physical_used_bytes: 13421895680,
    physical_available_bytes: 3543203840,
    cached_bytes: 2147483648,
    committed_bytes: 15032385536,
    pagefile_total_bytes: 8589934592,
    pagefile_used_bytes: 1073741824,
    pressure_level: 'elevated',
  },
  storage: {
    volumes: [
      {
        drive_letter: 'C:',
        label: 'OS',
        mount_point: 'C:\\',
        filesystem: 'NTFS',
        drive_type: 'fixed',
        total_bytes: 512110190592,
        available_bytes: 128000000000,
        read_bytes_per_sec: 125000,
        write_bytes_per_sec: 64000,
        temperature_c: null,
        health_percent: null,
      },
    ],
    total_read_bytes_per_sec: 250000,
    total_write_bytes_per_sec: 128000,
  },
  network: {
    interfaces: [
      {
        name: 'Ethernet',
        interface_type: 'ethernet',
        status: 'up',
        ipv4_addresses: ['192.168.1.10'],
        link_speed_mbps: 1000,
        download_bytes_per_sec: 450000,
        upload_bytes_per_sec: 90000,
        bytes_received: 1099511627776,
        bytes_sent: 549755813888,
      },
    ],
    latency_ms: 12,
    packet_loss_percent: 0,
  },
  thermals: {
    summary: { cpu_package_c: 70.5, gpu_c: 57 },
    sensors: [
      {
        id: 'sensor-cpu',
        name: 'CPU package',
        category: 'temperature',
        hardware_type: 'cpu',
        value: 70.5,
        critical_c: 100,
      },
    ],
    fans: [
      {
        id: 'fan-cpu',
        name: 'CPU fan',
        category: 'fan',
        value: 2100,
        max_rpm: 4000,
        percent: 52,
      },
    ],
  },
  battery: {
    present: true,
    battery_name: 'Li-Ion',
    charge_percent: 80,
    charging_state: 'discharging',
    estimated_runtime_seconds: 9000,
    health_percent: 77,
    cycle_count: 120,
    design_capacity_mwh: 60000,
    full_charge_capacity_mwh: 46000,
    discharge_rate_mw: 12000,
    voltage_mv: 12000,
    ac_connected: false,
  },
  alerts_summary: { active_count: 1, critical_count: 0 },
  processes: [
    {
      pid: 1234,
      ppid: 1000,
      name: 'demo.exe',
      exe_path: 'C:\\demo.exe',
      username: 'UDAY\\ASUS',
      status: 'running',
      cpu_percent: 2.5,
      memory_rss_bytes: 104857600,
      disk_read_bytes_per_sec: 10,
      disk_write_bytes_per_sec: 20,
      threads: 8,
      create_time_utc: '2026-12-14T07:55:00.000Z',
      create_time_epoch: 1797234900,
    },
  ],
};

export const SYSTEM_INFO = {
  hostname: 'uday',
  os: { name: 'Windows 11', version: '10.0.26100', architecture: 'AMD64' },
  uptime_seconds: 3600,
  boot_time_utc: '2026-12-14T07:00:00.000Z',
  cpu: {
    model: 'AMD Ryzen 7 7435HS',
    physical_cores: 8,
    logical_cores: 16,
    max_clock_mhz: 4500,
  },
  memory: {
    total_physical_bytes: 16965099520,
    rated_speed_mts: 4800,
    configured_speed_mts: 4800,
  },
  power_source: 'AC',
};

export const PROCESS_LIST = {
  items: [
    {
      pid: 1234,
      ppid: 1000,
      name: 'demo.exe',
      exe_path: 'C:\\demo.exe',
      username: 'UDAY\\ASUS',
      status: 'running',
      cpu_percent: 2.5,
      memory_rss_bytes: 104857600,
      disk_read_bytes_per_sec: 10,
      disk_write_bytes_per_sec: 20,
      threads: 8,
      create_time_utc: '2026-12-14T07:55:00.000Z',
      create_time_epoch: 1797234900,
      is_protected: false,
    },
  ],
  summary: { total_processes: 1, total_threads: 8, running_processes: 1 },
  pagination: { page: 1, page_size: 100, total_items: 1, total_pages: 1, has_next: false, has_prev: false },
};

export const ALERT_LIST = {
  items: [
    {
      id: 'alert-1',
      rule_id: 'cpu_temp',
      severity: 'warning',
      state: 'active',
      title: 'CPU temperature high',
      explanation: 'The CPU package temperature passed the configured limit.',
      metric_name: 'cpu_temp_c',
      current_value: 92,
      threshold_value: 90,
      unit: '°C',
      triggered_at_utc: '2026-12-14T07:59:00.000Z',
    },
  ],
  pagination: { page: 1, page_size: 100, total_items: 1, total_pages: 1, has_next: false, has_prev: false },
};

export const CAPABILITIES = {
  platform: 'windows',
  is_elevated: false,
  features: {
    remote_power_actions: {
      supported: true,
      status: 'available',
      source: 'shutdown.exe',
      requires_admin: false,
      reason: null,
    },
    process_termination: {
      supported: true,
      status: 'available',
      source: 'psutil',
      requires_admin: false,
      reason: null,
    },
  },
};
