import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, RefreshCw } from 'lucide-react';
import { api, errorMessage, ApiError } from '../../lib/api/client';
import type { HistoryResponse } from '../../lib/api/types';
import { useConnection } from '../../lib/store/telemetry';
import { EChart } from '../charts/EChart';
import { Panel } from '../ui/Panel';
import { Button } from '../ui/Button';
import { EmptyState, ErrorState } from '../ui/EmptyState';
import { SegmentedControl } from '../ui/SegmentedControl';
import { MetricTile } from '../ui/MetricTile';
import { useNow } from '../../lib/hooks/useEnvironment';
import { percent, bytes, celsius, number } from '../../lib/format';

type RangeKey = '10m' | '1h' | '6h' | '24h' | '7d';

const RANGES: Record<RangeKey, { label: string; seconds: number; resolution: 'auto' | '1s' }> = {
  '10m': { label: '10 min', seconds: 600, resolution: '1s' },
  '1h': { label: '1 hour', seconds: 3600, resolution: 'auto' },
  '6h': { label: '6 hours', seconds: 21600, resolution: 'auto' },
  '24h': { label: '24 hours', seconds: 86400, resolution: 'auto' },
  '7d': { label: '7 days', seconds: 604800, resolution: 'auto' },
};

function timeLabel(t: number, range: RangeKey): string {
  const date = new Date(t);
  if (range === '7d') {
    return date.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
  }
  if (range === '6h' || range === '24h') {
    return date.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function baseOption(points: HistoryResponse['points'], range: RangeKey, series: Array<{ name: string; color: string; key: string }>, unit: string, formatter?: (value: number) => string) {
  return {
    animation: false,
    grid: { left: 48, right: 12, top: 28, bottom: 24 },
    legend: { data: series.map((item) => item.name), textStyle: { color: 'var(--ink-muted)', fontSize: 10 }, top: 0, right: 0 },
    tooltip: {
      trigger: 'axis',
      backgroundColor: 'var(--surface)',
      borderColor: 'var(--line)',
      textStyle: { color: 'var(--ink)', fontSize: 11 },
      valueFormatter: formatter,
    },
    xAxis: {
      type: 'category',
      data: points.map((point) => timeLabel(point.t, range)),
      axisLabel: { color: 'var(--ink-faint)', fontSize: 10 },
      axisLine: { lineStyle: { color: 'var(--line)' } },
      axisTick: { show: false },
    },
    yAxis: {
      type: 'value',
      name: unit,
      nameTextStyle: { color: 'var(--ink-faint)', fontSize: 10 },
      splitLine: { lineStyle: { color: 'var(--line)', type: 'dashed' } },
      axisLabel: { color: 'var(--ink-faint)', fontSize: 10, formatter },
    },
    series: series.map((item) => ({
      name: item.name,
      type: 'line',
      data: points.map((point) => point[item.key] ?? null),
      showSymbol: false,
      connectNulls: false,
      lineStyle: { width: 1.5, color: item.color },
      areaStyle: { color: item.color, opacity: 0.06 },
    })),
  };
}

export function AnalyticsPage() {
  const [range, setRange] = useState<RangeKey>('1h');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const now = useNow(30000);
  const canQuery = useConnection((state) => state.canQuery);
  const linkStatus = useConnection((state) => state.status);
  const spec = RANGES[range];
  const from = new Date(now - spec.seconds * 1000).toISOString();
  const to = new Date(now).toISOString();

  const historyQuery = useQuery({
    queryKey: ['history', range, from.slice(0, 16)],
    queryFn: ({ signal }) => api.history({ from, to, resolution: spec.resolution }, signal),
    enabled: canQuery,
    refetchInterval: canQuery ? 30000 : false,
    retry: 1,
  });

  const data = historyQuery.data;
  const points = useMemo(() => data?.points ?? [], [data]);
  const authIssue =
    linkStatus === 'unauthorized' || (historyQuery.error instanceof ApiError && historyQuery.error.kind === 'auth');
  const unsupported = historyQuery.error instanceof ApiError && historyQuery.error.kind === 'unsupported';

  const utilOption = useMemo(
    () =>
      baseOption(points, range, [
        { name: 'CPU', color: 'var(--series-1)', key: 'cpu_util_avg' },
        { name: 'Memory', color: 'var(--series-3)', key: 'mem_util_avg' },
        { name: 'GPU', color: 'var(--series-2)', key: 'gpu_util_avg' },
      ], '%', (value) => `${value}%`),
    [points, range],
  );

  const tempOption = useMemo(
    () =>
      baseOption(points, range, [
        { name: 'CPU', color: 'var(--series-1)', key: 'cpu_temp_avg' },
        { name: 'GPU', color: 'var(--series-2)', key: 'gpu_temp_avg' },
      ], '°C', (value) => `${value}°`),
    [points, range],
  );

  const ioOption = useMemo(
    () =>
      baseOption(points, range, [
        { name: 'Disk read', color: 'var(--series-1)', key: 'disk_read_bps_avg' },
        { name: 'Disk write', color: 'var(--series-2)', key: 'disk_write_bps_avg' },
        { name: 'Network down', color: 'var(--series-3)', key: 'net_down_bps_avg' },
        { name: 'Network up', color: 'var(--series-4)', key: 'net_up_bps_avg' },
      ], 'per second', (value) => `${bytes(value)}/s`),
    [points, range],
  );

  const aggregates = data?.aggregates ?? {};
  const cpu = aggregates['cpu_util_percent'];
  const memory = aggregates['mem_util_percent'];
  const gpu = aggregates['gpu_util_percent'];
  const temp = aggregates['cpu_temp_c'];

  const download = async () => {
    setExporting(true);
    setExportError(null);
    try {
      const file = await api.exportHistoryCsv({ from, to, resolution: spec.resolution });
      const url = URL.createObjectURL(file.blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = file.filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (error) {
      setExportError(errorMessage(error));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Analytics</h2>
          <p className="text-xs text-ink-muted">
            Historical trends from the agent database
            {data ? ` · ${number(points.length)} points · ${data.resolution} resolution` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            value={range}
            onChange={setRange}
            options={(Object.keys(RANGES) as RangeKey[]).map((key) => ({ value: key, label: RANGES[key].label }))}
          />
          <Button
            size="sm"
            onClick={() => void historyQuery.refetch()}
            iconLeft={<RefreshCw size={12} />}
            aria-label="Refresh history"
          >
            Refresh
          </Button>
          <Button
            size="sm"
            onClick={() => void download()}
            disabled={exporting || points.length === 0}
            iconLeft={<Download size={12} />}
          >
            CSV
          </Button>
        </div>
      </div>

      {exportError && (
        <div className="rounded-control border border-line bg-surface px-3 py-2 text-xs text-bad">{exportError}</div>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <MetricTile label="CPU average" value={percent(cpu?.avg ?? null, 1)} hint={cpu ? `min ${percent(cpu.min, 1)}` : undefined} />
        <MetricTile label="CPU peak" value={percent(cpu?.max ?? null, 1)} hint={cpu?.peakAt ? new Date(cpu.peakAt).toLocaleTimeString('en-US', { hour12: false }) : undefined} />
        <MetricTile label="Memory average" value={percent(memory?.avg ?? null, 1)} hint={memory ? `peak ${percent(memory.max, 1)}` : undefined} />
        <MetricTile label="GPU peak" value={percent(gpu?.max ?? null, 1)} hint={gpu ? `avg ${percent(gpu.avg, 1)}` : undefined} />
        <MetricTile label="CPU temperature" value={celsius(temp?.avg ?? null, 1)} hint={temp ? `peak ${celsius(temp.max, 1)}` : undefined} />
        <MetricTile
          label="Retention"
          value={data?.retentionDays === null || data?.retentionDays === undefined ? '—' : `${data.retentionDays} days`}
          hint="agent database"
        />
      </div>

      {authIssue || historyQuery.isError ? (
        <Panel title="History unavailable">
          <ErrorState
            title={
              authIssue
                ? 'Authentication required'
                : unsupported
                  ? 'This agent does not expose history'
                  : 'Cannot load history'
            }
            detail={
              authIssue
                ? 'Add a valid access token in Settings, then retry. History is authenticated.'
                : unsupported
                  ? 'The running agent version returned an unsupported response for the history endpoint.'
                  : errorMessage(historyQuery.error)
            }
            onRetry={() => void historyQuery.refetch()}
          />
        </Panel>
      ) : historyQuery.isLoading ? (
        <Panel title="History">
          <div className="space-y-2">
            <div className="skeleton h-48 rounded-control" />
          </div>
        </Panel>
      ) : points.length === 0 ? (
        <Panel title="History">
          <EmptyState
            title="No historical points yet"
            detail="The agent database has no samples for this window. Let the agent run and try a wider range."
          />
        </Panel>
      ) : (
        <>
          <Panel title="Utilization" subtitle="Percent · average per bucket">
            <EChart option={utilOption} height={230} />
          </Panel>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <Panel title="Temperature" subtitle="Degrees Celsius">
              <EChart option={tempOption} height={210} />
            </Panel>
            <Panel title="Throughput" subtitle="Bytes per second">
              <EChart option={ioOption} height={210} />
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
