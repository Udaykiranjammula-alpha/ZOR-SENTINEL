import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Lock, RefreshCw, Search, X } from 'lucide-react';
import { api, errorMessage, ApiError } from '../../lib/api/client';
import type { ProcessEntry, ProcessStatus } from '../../lib/api/types';
import { useConnection } from '../../lib/store/telemetry';
import { Button } from '../ui/Button';
import { Panel } from '../ui/Panel';
import { EmptyState, ErrorState } from '../ui/EmptyState';
import { Dialog } from '../ui/Dialog';
import { SegmentedControl } from '../ui/SegmentedControl';
import { percent, bytes, rate, number } from '../../lib/format';

type StatusFilter = 'all' | 'running' | 'sleeping' | 'stopped' | 'suspended';
type SortKey = 'cpu_percent' | 'memory_rss_bytes' | 'name' | 'pid' | 'disk_bytes_per_sec' | 'threads';

const PAGE_SIZE = 100;

const COLUMNS: Array<{ key: SortKey | null; label: string; align?: 'right' }> = [
  { key: 'name', label: 'Process' },
  { key: 'pid', label: 'PID', align: 'right' },
  { key: null, label: 'User' },
  { key: null, label: 'Status' },
  { key: 'cpu_percent', label: 'CPU', align: 'right' },
  { key: 'memory_rss_bytes', label: 'Memory', align: 'right' },
  { key: 'disk_bytes_per_sec', label: 'Disk', align: 'right' },
  { key: 'threads', label: 'Threads', align: 'right' },
  { key: null, label: '' },
];

const STATUS_STYLE: Record<ProcessStatus, { badge: string; dot: string }> = {
  running: { badge: 'ok', dot: 'bg-ok' },
  sleeping: { badge: '', dot: 'bg-ink-faint' },
  suspended: { badge: 'warn', dot: 'bg-warn' },
  stopped: { badge: 'bad', dot: 'bg-bad' },
  unknown: { badge: '', dot: 'bg-ink-faint/60' },
};

function cpuBarTone(cpuPercent: number | null): string {
  if (cpuPercent === null) return 'bg-series-1';
  if (cpuPercent >= 80) return 'bg-bad';
  if (cpuPercent >= 50) return 'bg-warn';
  return 'bg-series-1';
}

export function ProcessesPage({ query }: { query: URLSearchParams }) {
  const queryParam = query.get('q') ?? '';
  const [draft, setDraft] = useState(queryParam);
  const [search, setSearch] = useState(queryParam);
  const [status, setStatus] = useState<StatusFilter>('all');
  const [sortBy, setSortBy] = useState<SortKey>('cpu_percent');
  const [order, setOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [pending, setPending] = useState<{ proc: ProcessEntry; token: string; warning: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDraft(queryParam);
    setSearch(queryParam);
    setPage(1);
  }, [queryParam]);

  const canQuery = useConnection((state) => state.canQuery);
  const linkStatus = useConnection((state) => state.status);

  const processesQuery = useQuery({
    queryKey: ['processes', 'page', search, status, sortBy, order, page],
    queryFn: ({ signal }) =>
      api.processes(
        { page, pageSize: PAGE_SIZE, sortBy, sortOrder: order, search: search || undefined, status },
        signal,
      ),
    enabled: canQuery,
    refetchInterval: canQuery ? 5000 : false,
    retry: 1,
  });

  const authIssue =
    linkStatus === 'unauthorized' || (processesQuery.error instanceof ApiError && processesQuery.error.kind === 'auth');

  const data = processesQuery.data;
  const items = useMemo(() => data?.items ?? [], [data?.items]);
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const maxMemBytes = useMemo(() => {
    const peak = items.reduce((max, proc) => Math.max(max, proc.memoryBytes ?? 0), 0);
    return peak > 0 ? peak : null;
  }, [items]);

  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    setSearch(draft.trim());
    setPage(1);
  };

  const clearSearch = () => {
    setDraft('');
    setSearch('');
    setPage(1);
    searchInputRef.current?.focus();
  };

  const changeSort = (key: SortKey | null) => {
    if (!key) return;
    if (key === sortBy) {
      setOrder((current) => (current === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(key);
      setOrder(key === 'name' ? 'asc' : 'desc');
    }
    setPage(1);
  };

  const beginTerminate = async (proc: ProcessEntry) => {
    setActionError(null);
    setFeedback(null);
    if (proc.startedEpoch === null) {
      setFeedback('Safe termination is disabled: the agent did not report this process creation time.');
      return;
    }
    setBusy(true);
    try {
      const challenge = await api.challenge('process_terminate', {
        pid: proc.pid,
        expected_create_time: proc.startedEpoch,
      });
      setPending({ proc, token: challenge.token, warning: challenge.warning });
    } catch (error) {
      setFeedback(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const confirmTerminate = async () => {
    if (!pending) return;
    setBusy(true);
    setActionError(null);
    try {
      await api.terminateProcess(pending.proc.pid, {
        confirm: true,
        confirmation_token: pending.token,
        expected_create_time: pending.proc.startedEpoch,
        force: false,
        reason: 'Requested from ZOR Sentinel',
      });
      setFeedback(`Terminated ${pending.proc.name} (PID ${pending.proc.pid}).`);
      setPending(null);
      await processesQuery.refetch();
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const closeDialog = () => {
    if (busy) return;
    setPending(null);
    setActionError(null);
  };

  return (
    <div className="page-shell">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Processes</h2>
          <p className="text-xs text-ink-muted">
            {data ? `${number(total)} processes reported by the agent` : 'Process inventory'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <form onSubmit={submitSearch} className="flex items-center gap-1.5">
            <div className="inset-well flex h-7 w-52 items-center gap-1.5 px-2">
              <Search size={12} className="shrink-0 text-ink-muted" aria-hidden="true" />
              <input
                ref={searchInputRef}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder="Name, path or PID"
                aria-label="Search processes"
                className="min-w-0 flex-1 bg-transparent text-xs text-ink outline-none placeholder:text-ink-faint"
              />
              {draft.length > 0 && (
                <button
                  type="button"
                  onClick={clearSearch}
                  aria-label="Clear search"
                  title="Clear search"
                  className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm text-ink-faint transition-colors hover:bg-selection hover:text-ink focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                >
                  <X size={11} aria-hidden="true" />
                </button>
              )}
            </div>
            <Button type="submit" size="sm" variant="secondary">
              Search
            </Button>
          </form>
          <SegmentedControl
            value={status}
            onChange={(next) => {
              setStatus(next);
              setPage(1);
            }}
            ariaLabel="Process status filter"
            options={[
              { value: 'all', label: 'All' },
              { value: 'running', label: 'Running' },
              { value: 'sleeping', label: 'Sleeping' },
            ]}
          />
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void processesQuery.refetch()}
            iconLeft={
              <RefreshCw
                size={12}
                className={processesQuery.isFetching ? 'animate-spin' : undefined}
                aria-hidden="true"
              />
            }
            aria-label="Refresh processes"
          >
            Refresh
          </Button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-control border border-line bg-surface px-3 py-2 text-xs text-ink-muted"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss notification"
            className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm text-ink-faint transition-colors hover:bg-inset hover:text-ink focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
          >
            <X size={11} aria-hidden="true" />
          </button>
        </div>
      )}

      <Panel
        title="Process inventory"
        subtitle={data ? `Page ${page} of ${totalPages}` : 'Unavailable'}
        bodyClassName="p-0"
      >
        {processesQuery.isLoading ? (
          <div className="space-y-1.5 p-3">
            {Array.from({ length: 8 }, (_, index) => (
              <div key={index} className="skeleton h-7 rounded-control" />
            ))}
          </div>
        ) : authIssue || processesQuery.isError ? (
          <ErrorState
            title={authIssue ? 'Authentication required' : 'Cannot load processes'}
            detail={
              authIssue
                ? 'Add a valid access token in Settings, then retry. The agent protects process data.'
                : errorMessage(processesQuery.error)
            }
            onRetry={() => void processesQuery.refetch()}
          />
        ) : items.length === 0 ? (
          <EmptyState
            title="No matching processes"
            detail={search ? `No process matches “${search}”.` : 'The agent reported no processes for this filter.'}
          />
        ) : (
          <div className="max-h-[620px] overflow-auto">
            <table className="w-full min-w-[900px] text-xs">
              <thead>
                <tr className="text-left text-[10px] font-medium text-ink-faint">
                  {COLUMNS.map((column) => (
                    <th
                      key={column.label || 'action'}
                      aria-sort={
                        column.key && sortBy === column.key
                          ? order === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : undefined
                      }
                      className={`sticky-th px-3 py-2 font-medium ${column.align === 'right' ? 'text-right' : ''}`}
                    >
                      {column.key ? (
                        <button
                          type="button"
                          onClick={() => changeSort(column.key)}
                          className={`inline-flex items-center gap-1 transition-colors hover:text-ink ${column.align === 'right' ? 'flex-row-reverse' : ''}`}
                        >
                          {column.label}
                          {sortBy === column.key &&
                            (order === 'asc' ? (
                              <ArrowUp size={10} aria-hidden="true" />
                            ) : (
                              <ArrowDown size={10} aria-hidden="true" />
                            ))}
                        </button>
                      ) : (
                        column.label
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {items.map((proc) => (
                  <ProcessRow
                    key={`${proc.pid}-${proc.startedAt ?? ''}`}
                    proc={proc}
                    maxMemBytes={maxMemBytes}
                    busy={busy}
                    onTerminate={(target) => void beginTerminate(target)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <div className="flex items-center justify-between gap-3 text-xs text-ink-muted">
        <span className="tnum">
          {data ? `${items.length} shown · ${number(total)} total` : '—'}
        </span>
        <div className="flex items-center gap-1.5">
          <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>
            Previous
          </Button>
          <span className="tnum px-1">
            {page} / {totalPages}
          </span>
          <Button
            size="sm"
            variant="secondary"
            disabled={page >= totalPages}
            onClick={() => setPage((value) => Math.min(totalPages, value + 1))}
          >
            Next
          </Button>
        </div>
      </div>

      <Dialog
        open={pending !== null}
        onClose={closeDialog}
        title="End process"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={closeDialog} disabled={busy}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" onClick={() => void confirmTerminate()} disabled={busy}>
              {busy ? 'Ending…' : 'End process'}
            </Button>
          </>
        }
      >
        {pending && (
          <div className="space-y-2 text-xs text-ink-muted">
            <p className="text-ink">
              {pending.proc.name} <span className="tnum text-ink-muted">PID {pending.proc.pid}</span>
            </p>
            <p>{pending.warning}</p>
            {actionError && <p className="text-bad">{actionError}</p>}
          </div>
        )}
      </Dialog>
    </div>
  );
}

/** Subtle inline micro-bar paired with a right-aligned tabular metric value. */
function MetricCellBar({
  pct,
  label,
  barClassName,
  valueClassName = 'text-ink-muted',
  labelWidthClass = 'w-12',
}: {
  pct: number | null;
  label: string;
  barClassName: string;
  valueClassName?: string;
  labelWidthClass?: string;
}) {
  const widthPct = pct !== null ? Math.min(100, Math.max(0, pct)) : 0;
  return (
    <div className="inline-flex items-center justify-end gap-1.5">
      <div className="hidden h-1.5 w-10 overflow-hidden rounded-full bg-inset sm:block" aria-hidden="true">
        <div
          className={`tabular-bar h-full rounded-full ${barClassName}`}
          style={{ width: `${widthPct}%`, opacity: pct !== null && pct > 0 ? 0.85 : 0 }}
        />
      </div>
      <span className={`tnum text-right ${labelWidthClass} ${valueClassName}`}>{label}</span>
    </div>
  );
}

function ProcessRow({
  proc,
  maxMemBytes,
  busy,
  onTerminate,
}: {
  proc: ProcessEntry;
  maxMemBytes: number | null;
  busy: boolean;
  onTerminate: (proc: ProcessEntry) => void;
}) {
  const statusStyle = STATUS_STYLE[proc.status];
  const memBarPct =
    proc.memoryBytes !== null && maxMemBytes !== null ? (proc.memoryBytes / maxMemBytes) * 100 : null;

  return (
    <tr className="border-b border-line transition-colors duration-100 last:border-0 hover:bg-inset">
      <td className="max-w-[280px] px-3 py-1.5">
        <span className="flex items-center gap-1.5">
          <span className="truncate font-medium text-ink" title={proc.name}>
            {proc.name}
          </span>
          {proc.isProtected && (
            <span className="badge shrink-0" title={proc.protectionReason ?? 'Protected system process'}>
              <Lock size={9} className="shrink-0 text-ink-faint" aria-hidden="true" />
              Protected
            </span>
          )}
        </span>
        <span className="block truncate text-[10px] text-ink-faint" title={proc.path ?? undefined}>
          {proc.path ?? 'path unavailable'}
        </span>
      </td>
      <td className="px-3 py-1.5 text-right tnum text-ink-muted">{proc.pid}</td>
      <td className="max-w-[140px] truncate px-3 py-1.5 text-ink-muted" title={proc.user ?? undefined}>
        {proc.user ?? '—'}
      </td>
      <td className="px-3 py-1.5">
        <span className={`badge ${statusStyle.badge}`}>
          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusStyle.dot}`} aria-hidden="true" />
          {proc.status}
        </span>
      </td>
      <td className="px-3 py-1.5 text-right">
        <MetricCellBar
          pct={proc.cpuPercent}
          label={percent(proc.cpuPercent, 1)}
          barClassName={cpuBarTone(proc.cpuPercent)}
          valueClassName="text-ink"
          labelWidthClass="w-11"
        />
      </td>
      <td className="px-3 py-1.5 text-right">
        <MetricCellBar
          pct={memBarPct}
          label={bytes(proc.memoryBytes)}
          barClassName="bg-series-3"
          valueClassName="text-ink-muted"
          labelWidthClass="w-16"
        />
      </td>
      <td className="px-3 py-1.5 text-right tnum text-ink-muted">{rate(proc.diskBytesPerSecond)}</td>
      <td className="px-3 py-1.5 text-right tnum text-ink-muted">{number(proc.threadCount)}</td>
      <td className="px-3 py-1.5 text-right">
        <Button
          size="sm"
          variant="ghost"
          disabled={busy || proc.isProtected || proc.startedEpoch === null}
          title={
            proc.isProtected
              ? proc.protectionReason ?? 'Protected system process'
              : proc.startedEpoch === null
                ? 'Creation time unavailable; safe termination is disabled'
                : 'End this process'
          }
          onClick={() => onTerminate(proc)}
        >
          End
        </Button>
      </td>
    </tr>
  );
}
