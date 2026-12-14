import { describe, expect, it } from 'vitest';
import { normalizeHistory } from '../src/lib/api/normalize';

const AGENT_RESPONSE = {
  api_version: '1.0.0',
  from_utc: '2026-12-14T06:33:07.898Z',
  to_utc: '2026-12-14T07:33:07.898Z',
  resolution_used: '10s',
  point_count: 2,
  retention_days: 30,
  aggregates: {
    cpu_util_percent: {
      min: 21.31,
      max: 59.17,
      avg: 41.59,
      latest: 46.6,
      unit: '%',
      peak_at_utc: '2026-12-14T07:23:50.000Z',
    },
    cpu_temp_c: { min: null, max: null, avg: null, latest: null, unit: '°C', peak_at_utc: null },
  },
  points: [
    { timestamp_utc: '2026-12-14T07:32:50.000Z', cpu_util_avg: 46.6, cpu_temp_avg: null },
    { timestamp_utc: '2026-12-14T07:33:00.000Z', cpu_util_avg: 44.1, cpu_temp_avg: 73.6 },
  ],
};

describe('normalizeHistory', () => {
  it('reads ISO timestamps as epoch milliseconds', () => {
    const history = normalizeHistory(AGENT_RESPONSE);

    expect(history.points).toHaveLength(2);
    expect(history.points[0].t).toBe(Date.parse('2026-12-14T07:32:50.000Z'));
    expect(history.points[1].t).toBe(Date.parse('2026-12-14T07:33:00.000Z'));
    expect(history.points[0].cpu_util_avg).toBe(46.6);
  });

  it('keeps a missing sensor reading as null instead of zero', () => {
    const history = normalizeHistory(AGENT_RESPONSE);
    expect(history.points[0].cpu_temp_avg).toBeNull();
  });

  it('drops points without a usable timestamp', () => {
    const history = normalizeHistory({
      ...AGENT_RESPONSE,
      points: [
        { timestamp_utc: 'not a date', cpu_util_avg: 10 },
        { timestamp_utc: '2026-12-14T07:33:00.000Z', cpu_util_avg: 44.1 },
      ],
    });

    expect(history.points).toHaveLength(1);
    expect(history.points[0].cpu_util_avg).toBe(44.1);
  });

  it('reads resolution, retention and aggregate keys from the agent', () => {
    const history = normalizeHistory(AGENT_RESPONSE);

    expect(history.resolution).toBe('10s');
    expect(history.retentionDays).toBe(30);
    expect(history.from).toBe('2026-12-14T06:33:07.898Z');
    expect(history.to).toBe('2026-12-14T07:33:07.898Z');
    expect(history.aggregates.cpu_util_percent.avg).toBe(41.59);
    expect(history.aggregates.cpu_util_percent.peakAt).toBe('2026-12-14T07:23:50.000Z');
    expect(history.aggregates.cpu_temp_c.avg).toBeNull();
  });

  it('returns an honest empty result when the agent has no history', () => {
    const history = normalizeHistory({ ...AGENT_RESPONSE, points: [], aggregates: {} });

    expect(history.points).toEqual([]);
    expect(history.aggregates).toEqual({});
    expect(history.series).toEqual([]);
  });
});
