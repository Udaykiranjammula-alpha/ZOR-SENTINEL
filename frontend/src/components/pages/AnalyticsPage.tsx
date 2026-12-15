import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Download, RefreshCw, X } from 'lucide-react';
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
import {
  percent,
  celsius,
  number,
  clockTime,
  formatChartPercent,
  formatChartCelsius,
  formatChartRate,
} from '../../lib/format';

type RangeKey = '10m' | '1h' | '6h' | '24h' | '7d';

interface SeriesSpec {
  name: string;
  color: string;
  key: string;
}

const RANGES: Record<RangeKey, { label: string; seconds: number; resolution: 'auto' | '1s' }> = {
  '10m': { label: '10 min', seconds: 600, resolution: '1s' },
  '1h': { label: '1 hour', seconds: 3600, resolution: 'auto' },
  '6h': { label: '6 hours', seconds: 21600, resolution: 'auto' },
  '24h': { label: '24 hours', seconds: 86400, resolution: 'auto' },
  '7d': { label: '7 days', seconds: 604800, resolution: 'auto' },
};

const UTIL_SERIES: SeriesSpec[] = [
  { name: 'CPU', color: 'var(--series-1)', key: 'cpu_util_avg' },
  { name: 'Memory', color: 'var(--series-3)', key: 'mem_util_avg' },
  { name: 'GPU', color: 'var(--series-2)', key: 'gpu_util_avg' },
];

const TEMP_SERIES: SeriesSpec[] = [
  { name: 'CPU', color: 'var(--series-1)', key: 'cpu_temp_avg' },
  { name: 'GPU', color: 'var(--series-2)', key: 'gpu_temp_avg' },
];

const IO_SERIES: SeriesSpec[] = [
  { name: 'Disk read', color: 'var(--series-1)', key: 'disk_read_bps_avg' },
  { name: 'Disk write', color: 'var(--series-2)', key: 'disk_write_bps_avg' },
  { name: 'Network down', color: 'var(--series-3)', key: 'net_down_bps_avg' },
  { name: 'Network up', color: 'var(--series-4)', key: 'net_up_bps_avg' },
];

const formatPercentTooltip = (value: number | null) => formatChartPercent(value, 1);
const formatCelsiusTooltip = (value: number | null) => formatChartCelsius(value, 1);
const formatRateTooltip = (value: number | null) => formatChartRate(value, 1);

function timeLabel(t: number, range: RangeKey): string {
  const date = new Date(t);
  if (range === '7d') {
    return date.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }
  if (range === '6h' || range === '24h') {
    return date.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function activeSeries(points: HistoryResponse['points'], specs: SeriesSpec[]): SeriesSpec[] {
  return specs.filter((item) => points.some((point) => point[item.key] !== null && point[item.key] !== undefined));
}

function buildHistoryOption(
  points: HistoryResponse['points'],
  range: RangeKey,
  seriesSpecs: SeriesSpec[],
  axisFormatter: (value: number) => string,
  yAxisBounds?: { min?: number; max?: number | ((extent: { max: number }) => number) },
) {
  const visible = activeSeries(points, seriesSpecs);
  return {
    grid: { left: 8, right: 12, top: 28, bottom: 20 },
    legend: {
      data: visible.map((item) => item.name),
      textStyle: { color: 'var(--ink-muted)', fontSize: 10 },
      top: 0,
      right: 0,
    },
    tooltip: { trigger: 'axis' },
    xAxis: {
      type: 'category',
      data: points.map((point) => timeLabel(point.t, range)),
      axisLabel: { color: 'var(--ink-faint)', fontSize: 10 },
      axisLine: { lineStyle: { color: 'var(--line)' } },
      axisTick: { show: false },
    },
    yAxis: {
      type: 'value',
      min: yAxisBounds?.min,
      max: yAxisBounds?.max,
      splitLine: { lineStyle: { color: 'var(--line)', type: 'dashed' } },
      axisLabel: { color: 'var(--ink-faint)', fontSize: 10, formatter: axisFormatter },
    },
    series: visible.map((item) => ({
      name: item.name,
      type: 'line',
      data: points.map((point) => point[item.key] ?? null),
      showSymbol: false,
      connectNulls: false,
      lineStyle: { width: 1.5, color: item.color },
      areaStyle: { opacity: 0.08 },
    })),
  };
}

function loadTone(value: number | null | undefined, warnAt = 75, badAt = 90): 'ok' | 'warn' | 'bad' | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  if (value >= badAt) return 'bad';
  if (value >= warnAt) return 'warn';
  return 'ok';
}

export function AnalyticsPage() {
  const [range, setRange] = useState<RangeKey>('1h');
  const [exporting, setExporting] = useState(false);
  const [exportFeedback, setExportFeedback] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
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

  const hasUtilData = useMemo(() => activeSeries(points, UTIL_SERIES).length > 0, [points]);
  const hasTempData = useMemo(() => activeSeries(points, TEMP_SERIES).length > 0, [points]);
  const hasIoData = useMemo(() => activeSeries(points, IO_SERIES).length > 0, [points]);

  const utilOption = useMemo(
    () =>
      buildHistoryOption(
        points,
        range,
        UTIL_SERIES,
        (value) => formatChartPercent(value, 0),
        { min: 0, max: (extent) => (extent.max > 100 ? Math.ceil(extent.max) : 100) },
      ),
    [points, range],
  );

  const tempOption = useMemo(
    () => buildHistoryOption(points, range, TEMP_SERIES, (value) => formatChartCelsius(value, 0)),
    [points, range],
  );

  const ioOption = useMemo(
    () =>
      buildHistoryOption(points, range, IO_SERIES, (value) => formatChartRate(value, 1), {
        min: 0,
      }),
    [points, range],
  );

  const aggregates = data?.aggregates ?? {};
  const cpu = aggregates['cpu_util_percent'];
  const memory = aggregates['mem_util_percent'];
  const gpu = aggregates['gpu_util_percent'];
  const temp = aggregates['cpu_temp_c'];

  const handleRangeChange = (next: RangeKey) => {
    setRange(next);
    setExportFeedback(null);
  };

  const download = async () => {
    setExporting(true);
    setExportFeedback(null);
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
      setExportFeedback({
        tone: 'ok',
        text: `Exported ${file.filename} (${number(points.length)} points).`,
      });
    } catch (error) {
      setExportFeedback({ tone: 'bad', text: errorMessage(error) });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="page-shell">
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
            onChange={handleRangeChange}
            ariaLabel="History range"
            options={(Object.keys(RANGES) as RangeKey[]).map((key) => ({ value: key, label: RANGES[key].label }))}
          />
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void historyQuery.refetch()}
            iconLeft={
              <RefreshCw
                size={12}
                className={historyQuery.isFetching ? 'animate-spin' : undefined}
                aria-hidden="true"
              />
            }
            aria-label="Refresh history"
          >
            Refresh
          </Button>
          <Button
            size="sm"
            variant="secondary"
            loading={exporting}
            onClick={() => void download()}
            disabled={exporting || points.length === 0}
            iconLeft={<Download size={12} aria-hidden="true" />}
          >
            {exporting ? 'Exporting…' : 'CSV'}
          </Button>
        </div>
      </div>

      {exportFeedback && (
        <div
          role={exportFeedback.tone === 'bad' ? 'alert' : 'status'}
          className="surface-card flex items-center justify-between gap-2 px-3.5 py-2 text-xs"
          style={{
            borderColor: `color-mix(in srgb, var(${exportFeedback.tone === 'ok' ? '--ok' : '--bad'}) 35%, var(--line))`,
          }}
        >
          <span className="flex min-w-0 items-center gap-2">
            {exportFeedback.tone === 'ok' ? (
              <CheckCircle2 size={13} className="shrink-0 text-ok" aria-hidden="true" />
            ) : (
              <AlertCircle size={13} className="shrink-0 text-bad" aria-hidden="true" />
            )}
            <span className={exportFeedback.tone === 'bad' ? 'text-bad' : 'text-ink'}>{exportFeedback.text}</span>
          </span>
          <button
            type="button"
            onClick={() => setExportFeedback(null)}
            aria-label="Dismiss notification"
            className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm text-ink-faint transition-colors hover:bg-inset hover:text-ink focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
          >
            <X size={11} aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <MetricTile
          label="CPU average"
          value={percent(cpu?.avg ?? null, 1)}
          hint={cpu && cpu.min !== null ? `min ${percent(cpu.min, 1)}` : undefined}
          accent={loadTone(cpu?.avg)}
          loading={historyQuery.isLoading}
        />
        <MetricTile
          label="CPU peak"
          value={percent(cpu?.max ?? null, 1)}
          hint={cpu?.peakAt ? clockTime(cpu.peakAt) : undefined}
          accent={loadTone(cpu?.max)}
          loading={historyQuery.isLoading}
        />
        <MetricTile
          label="Memory average"
          value={percent(memory?.avg ?? null, 1)}
          hint={memory && memory.max !== null ? `peak ${percent(memory.max, 1)}` : undefined}
          accent={loadTone(memory?.avg, 80, 92)}
          loading={historyQuery.isLoading}
        />
        <MetricTile
          label="GPU peak"
          value={percent(gpu?.max ?? null, 1)}
          hint={gpu && gpu.avg !== null ? `avg ${percent(gpu.avg, 1)}` : undefined}
          accent={loadTone(gpu?.max, 80, 92)}
          loading={historyQuery.isLoading}
        />
        <MetricTile
          label="CPU temperature"
          value={celsius(temp?.avg ?? null, 1)}
          hint={temp && temp.max !== null ? `peak ${celsius(temp.max, 1)}` : undefined}
          accent={loadTone(temp?.avg)}
          loading={historyQuery.isLoading}
        />
        <MetricTile
          label="Retention"
          value={data?.retentionDays === null || data?.retentionDays === undefined ? '—' : `${data.retentionDays} days`}
          hint="agent database"
          loading={historyQuery.isLoading}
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
        <>
          <Panel title="Utilization" subtitle="Percent · average per bucket">
            <EChart option={{}} loading height={230} ariaLabel="Historical utilization" />
          </Panel>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <Panel title="Temperature" subtitle="Degrees Celsius">
              <EChart option={{}} loading height={210} ariaLabel="Historical temperature" />
            </Panel>
            <Panel title="Throughput" subtitle="Bytes per second">
              <EChart option={{}} loading height={210} ariaLabel="Historical throughput" />
            </Panel>
          </div>
        </>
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
            <EChart
              option={utilOption}
              height={230}
              empty={points.length < 2 || !hasUtilData}
              emptyTitle={points.length < 2 ? 'Collecting data' : 'No utilization history'}
              emptyDetail={
                points.length < 2
                  ? 'At least two historical buckets are needed to draw a trend.'
                  : 'CPU, memory, and GPU utilization readings were not recorded in this window.'
              }
              ariaLabel="Historical utilization"
              tooltipFormatter={formatPercentTooltip}
            />
          </Panel>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <Panel title="Temperature" subtitle="Degrees Celsius">
              <EChart
                option={tempOption}
                height={210}
                empty={points.length < 2 || !hasTempData}
                emptyTitle={points.length < 2 ? 'Collecting data' : 'No temperature history'}
                emptyDetail={
                  points.length < 2
                    ? 'At least two historical buckets are needed to draw a trend.'
                    : 'No temperature sensor readings were recorded in this window.'
                }
                ariaLabel="Historical temperature"
                tooltipFormatter={formatCelsiusTooltip}
              />
            </Panel>
            <Panel title="Throughput" subtitle="Bytes per second">
              <EChart
                option={ioOption}
                height={210}
                empty={points.length < 2 || !hasIoData}
                emptyTitle={points.length < 2 ? 'Collecting data' : 'No throughput history'}
                emptyDetail={
                  points.length < 2
                    ? 'At least two historical buckets are needed to draw a trend.'
                    : 'No disk or network throughput readings were recorded in this window.'
                }
                ariaLabel="Historical throughput"
                tooltipFormatter={formatRateTooltip}
              />
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
