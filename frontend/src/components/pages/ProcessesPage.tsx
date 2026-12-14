import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, RefreshCw, Search, ShieldAlert } from 'lucide-react';
import { api, errorMessage, ApiError } from '../../lib/api/client';
import type { ProcessEntry } from '../../lib/api/types';
import { useConnection } from '../../lib/store/telemetry';
import { Button } from '../ui/Button';
import { Panel } from '../ui/Panel';
import { EmptyState, ErrorState } from '../ui/EmptyState';
import { Dialog } from '../ui/Dialog';
import { SegmentedControl } from '../ui/SegmentedControl';
import { percent, bytes, number } from '../../lib/format';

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

export function ProcessesPage({ query }: { query: URLSearchParams }) {
  const initialSearch = query.get('q') ?? '';
  const [draft, setDraft] = useState(initialSearch);
  const [search, setSearch] = useState(initialSearch);
  const [status, setStatus] = useState<StatusFilter>('all');
  const [sortBy, setSortBy] = useState<SortKey>('cpu_percent');
  const [order, setOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [pending, setPending] = useState<{ proc: ProcessEntry; token: string; warning: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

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
  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    setSearch(draft.trim());
    setPage(1);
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

  const authIssue_unused = false;
  void authIssue_unused;

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Processes</h2>
          <p className="text-xs text-ink-muted">
            {data ? `${number(total)} processes reported by the agent` : 'Process inventory'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <form onSubmit={submitSearch} className="flex items-center gap-1.5">
            <label className="inset-well flex h-7 items-center gap-1.5 px-2">
              <Search size={12} className="text-ink-muted" />
              <input
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder="Name, path or PID"
                aria-label="Search processes"
                className="w-40 bg-transparent text-xs text-ink outline-none placeholder:text-ink-faint"
              />
            </label>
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
            iconLeft={<RefreshCw size={12} />}
            aria-label="Refresh processes"
          >
            Refresh
          </Button>
        </div>
      </div>

      {feedback && (
        <div className="rounded-control border border-line bg-surface px-3 py-2 text-xs text-ink-muted">{feedback}</div>
      )}

      <Panel
        title="Process inventory"
        subtitle={data ? `Page ${page} of ${totalPages}` : 'Unavailable'}
        dense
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
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-xs">
              <thead>
                <tr className="border-b border-line text-left text-[10px] font-medium text-ink-faint">
                  {COLUMNS.map((column) => (
                    <th key={column.label || 'action'} className={`px-3 py-2 font-medium ${column.align === 'right' ? 'text-right' : ''}`}>
                      {column.key ? (
                        <button
                          type="button"
                          onClick={() => changeSort(column.key)}
                          className={`inline-flex items-center gap-1 hover:text-ink ${column.align === 'right' ? 'flex-row-reverse' : ''}`}
                        >
                          {column.label}
                          {sortBy === column.key &&
                            (order === 'asc' ? <ArrowUp size={10} /> : <ArrowDown size={10} />)}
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
                  <tr key={`${proc.pid}-${proc.startedAt ?? ''}`} className="border-b border-line last:border-0 hover:bg-inset">
                    <td className="max-w-[280px] px-3 py-1.5">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate font-medium text-ink">{proc.name}</span>
                        {proc.isProtected && (
                          <span className="badge" title={proc.protectionReason ?? 'Protected process'}>
                            <ShieldAlert size={9} /> protected
                          </span>
                        )}
                      </span>
                      <span className="block truncate text-[10px] text-ink-faint">{proc.path ?? 'path unavailable'}</span>
                    </td>
                    <td className="px-3 py-1.5 text-right tnum text-ink-muted">{proc.pid}</td>
                    <td className="max-w-[150px] truncate px-3 py-1.5 text-ink-muted">{proc.user ?? '—'}</td>
                    <td className="px-3 py-1.5">
                      <span className={`badge ${proc.status === 'running' ? 'ok' : proc.status === 'stopped' ? 'bad' : ''}`}>
                        {proc.status}
                      </span>
                    </td>
                    <td className="px-3 py-1.5 text-right tnum text-ink">{percent(proc.cpuPercent, 1)}</td>
                    <td className="px-3 py-1.5 text-right tnum text-ink-muted">{bytes(proc.memoryBytes)}</td>
                    <td className="px-3 py-1.5 text-right tnum text-ink-muted">{bytes(proc.diskBytesPerSecond)}/s</td>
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
                        onClick={() => void beginTerminate(proc)}
                      >
                        End
                      </Button>
                    </td>
                  </tr>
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
        onClose={() => {
          if (!busy) setPending(null);
        }}
        title="End process"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setPending(null)} disabled={busy}>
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
