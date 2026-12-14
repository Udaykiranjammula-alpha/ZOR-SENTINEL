import type { AlertEntry, AlertSeverity } from '../api/types';
import type { HistorySample, TelemetrySnapshot } from '../store/telemetry';

const COOLDOWN_MS = 10 * 60 * 1000;
const lastFired = new Map<string, number>();

interface LocalAlertInput {
  key: string;
  severity: AlertSeverity;
  title: string;
  detail: string;
  metricName?: string;
  currentValue?: number | null;
  thresholdValue?: number | null;
  unit?: string | null;
}

function build(input: LocalAlertInput, now: number): AlertEntry {
  return {
    id: `local-${input.key}-${Math.floor(now / COOLDOWN_MS)}`,
    ruleId: `local:${input.key}`,
    severity: input.severity,
    state: 'active',
    source: 'local rule',
    title: input.title,
    detail: input.detail,
    metricName: input.metricName ?? null,
    currentValue: input.currentValue ?? null,
    thresholdValue: input.thresholdValue ?? null,
    unit: input.unit ?? null,
    createdAt: new Date(now).toISOString(),
    acknowledged: false,
  };
}

function fire(input: LocalAlertInput, now: number): AlertEntry | null {
  const last = lastFired.get(input.key) ?? 0;
  if (now - last < COOLDOWN_MS) return null;
  lastFired.set(input.key, now);
  return build(input, now);
}

/**
 * Local threshold rules. They run only on values the agent actually reported
 * and are labelled "local rule" so they are never mistaken for server alerts.
 */
export function evaluateLocalRules(
  snapshot: TelemetrySnapshot,
  samples: HistorySample[],
  now: number = Date.now(),
): AlertEntry[] {
  const out: AlertEntry[] = [];

  // Sustained high CPU (five consecutive samples at or above 90%).
  const lastFive = samples.slice(-5);
  if (lastFive.length === 5 && lastFive.every((sample) => sample.cpu !== null && sample.cpu >= 90)) {
    const alert = fire(
      {
        key: 'cpu-sustained',
        severity: 'warning',
        title: 'Processor sustained above 90%',
        detail: 'CPU utilization stayed at or above 90% for five consecutive samples.',
        metricName: 'cpu_util_percent',
        currentValue: lastFive[lastFive.length - 1]?.cpu ?? null,
        thresholdValue: 90,
        unit: '%',
      },
      now,
    );
    if (alert) out.push(alert);
  }

  // Memory pressure.
  const pressure = snapshot.memory.pressurePercent;
  const memRatio =
    snapshot.memory.usedBytes !== null && snapshot.memory.totalBytes !== null && snapshot.memory.totalBytes > 0
      ? (snapshot.memory.usedBytes / snapshot.memory.totalBytes) * 100
      : null;
  if ((pressure !== null && pressure >= 90) || (memRatio !== null && memRatio >= 92)) {
    const alert = fire(
      {
        key: 'memory-high',
        severity: 'warning',
        title: 'Memory pressure high',
        detail: 'Available memory is running low.',
        metricName: 'mem_util_percent',
        currentValue: memRatio ?? pressure,
        thresholdValue: 90,
        unit: '%',
      },
      now,
    );
    if (alert) out.push(alert);
  }

  // Disk space.
  for (const volume of snapshot.storage) {
    if (volume.totalBytes === null || volume.freeBytes === null || volume.totalBytes <= 0) continue;
    const freePercent = (volume.freeBytes / volume.totalBytes) * 100;
    if (freePercent < 5) {
      const critical = freePercent < 2;
      const alert = fire(
        {
          key: `disk-${critical ? 'critical' : 'low'}-${volume.id}`,
          severity: critical ? 'critical' : 'warning',
          title: `Low disk space on ${volume.label}`,
          detail: `Only ${freePercent.toFixed(1)}% free.`,
          metricName: 'disk_free_percent',
          currentValue: freePercent,
          thresholdValue: critical ? 2 : 5,
          unit: '%',
        },
        now,
      );
      if (alert) out.push(alert);
    }
    if (volume.healthPercent !== null && volume.healthPercent < 20) {
      const alert = fire(
        {
          key: `health-${volume.id}`,
          severity: 'critical',
          title: `Storage health degraded: ${volume.label}`,
          detail: `Health reported at ${volume.healthPercent.toFixed(0)}%.`,
          metricName: 'disk_health_percent',
          currentValue: volume.healthPercent,
          thresholdValue: 20,
          unit: '%',
        },
        now,
      );
      if (alert) out.push(alert);
    }
  }

  // Temperature.
  for (const sensor of snapshot.thermal.sensors) {
    if (sensor.temperatureC === null) continue;
    const limit = sensor.criticalC ?? 95;
    if (sensor.temperatureC >= limit) {
      const alert = fire(
        {
          key: `thermal-${sensor.id}`,
          severity: 'critical',
          title: `High temperature: ${sensor.label}`,
          detail: `${sensor.temperatureC.toFixed(0)}°C exceeds ${limit.toFixed(0)}°C.`,
          metricName: 'temperature_c',
          currentValue: sensor.temperatureC,
          thresholdValue: limit,
          unit: '°C',
        },
        now,
      );
      if (alert) out.push(alert);
    }
  }

  // Battery.
  if (
    snapshot.battery &&
    snapshot.battery.percent !== null &&
    snapshot.battery.percent <= 10 &&
    snapshot.battery.state === 'discharging'
  ) {
    const alert = fire(
      {
        key: 'battery-low',
        severity: 'warning',
        title: 'Battery low',
        detail: `${snapshot.battery.percent.toFixed(0)}% remaining.`,
        metricName: 'battery_percent',
        currentValue: snapshot.battery.percent,
        thresholdValue: 10,
        unit: '%',
      },
      now,
    );
    if (alert) out.push(alert);
  }

  return out;
}
