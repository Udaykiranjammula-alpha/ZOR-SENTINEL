import { describe, expect, it } from 'vitest';
import { normalizeAlert } from '../src/lib/api/client';

describe('normalizeAlert', () => {
  it('maps a server alert from the documented contract', () => {
    const alert = normalizeAlert({
      id: 'alert-1',
      rule_id: 'cpu_temp',
      severity: 'critical',
      state: 'active',
      title: 'CPU temperature high',
      explanation: 'The CPU package temperature passed the configured limit.',
      metric_name: 'cpu_temp_c',
      current_value: 92,
      threshold_value: 90,
      unit: '°C',
      triggered_at_utc: '2026-12-14T07:59:00.000Z',
    });

    expect(alert).toMatchObject({
      id: 'alert-1',
      ruleId: 'cpu_temp',
      severity: 'critical',
      state: 'active',
      source: 'cpu_temp_c',
      title: 'CPU temperature high',
      detail: 'The CPU package temperature passed the configured limit.',
      currentValue: 92,
      thresholdValue: 90,
      unit: '°C',
      createdAt: '2026-12-14T07:59:00.000Z',
      acknowledged: false,
    });
  });

  it('accepts message as a title when title is absent', () => {
    const alert = normalizeAlert({
      rule_id: 'disk_low',
      severity: 'warning',
      state: 'acknowledged',
      message: 'Disk space low',
    });

    expect(alert?.title).toBe('Disk space low');
    expect(alert?.acknowledged).toBe(true);
    expect(alert?.source).toBe('disk_low');
  });

  it('falls back to an info severity and an active state for unknown values', () => {
    const alert = normalizeAlert({ title: 'Unexpected reading', severity: 'urgent', state: 'open' });

    expect(alert).toMatchObject({ severity: 'info', state: 'active', acknowledged: false, source: 'agent' });
  });

  it('marks resolved alerts as acknowledged', () => {
    expect(normalizeAlert({ title: 'Resolved', state: 'resolved' })?.acknowledged).toBe(true);
  });

  it('does not coerce a non-numeric current value', () => {
    const alert = normalizeAlert({ title: 'String value', current_value: '92', threshold_value: 90 });
    expect(alert?.currentValue).toBeNull();
    expect(alert?.thresholdValue).toBe(90);
  });

  it('builds a stable fallback id, and rejects payloads without a title', () => {
    const alert = normalizeAlert({ message: 'No id here', triggered_at_utc: '2026-12-14T07:59:00.000Z' });
    expect(alert?.id).toBe('No id here-2026-12-14T07:59:00.000Z');

    expect(normalizeAlert({ id: 'no-title' })).toBeNull();
    expect(normalizeAlert(null)).toBeNull();
    expect(normalizeAlert('not an object')).toBeNull();
  });
});
