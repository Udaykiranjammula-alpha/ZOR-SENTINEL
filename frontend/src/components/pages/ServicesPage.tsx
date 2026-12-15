import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw, Search, X } from 'lucide-react';
import { api, errorMessage, ApiError } from '../../lib/api/client';
import type { ServiceEntry } from '../../lib/api/types';
import { useConnection } from '../../lib/store/telemetry';
import { Button } from '../ui/Button';
import { Panel } from '../ui/Panel';
import { EmptyState, ErrorState } from '../ui/EmptyState';
import { SegmentedControl } from '../ui/SegmentedControl';
import { MetricTile } from '../ui/MetricTile';
import { number } from '../../lib/format';

const PAGE_SIZE = 100;

const COLUMNS: Array<{ label: string; align?: 'right' }> = [
  { label: 'Service' },
  { label: 'Status' },
  { label: 'Start' },
  { label: 'PID', align: 'right' },
  { label: 'Account' },
];

const SERVICE_STATUS_STYLE: Record<ServiceEntry['status'], { badge: string; dot: string; label: string }> = {
  running: { badge: 'ok', dot: 'bg-ok', label: 'Running' },
  paused: { badge: 'warn', dot: 'bg-warn', label: 'Paused' },
  starting: { badge: 'warn', dot: 'bg-warn', label: 'Starting' },
  stopped: { badge: '', dot: 'bg-ink-faint', label: 'Stopped' },
  unknown: { badge: '', dot: 'bg-ink-faint/60', label: 'Unknown' },
};

const SERVICE_START_STYLE: Record<ServiceEntry['startType'], { badge: string; label: string }> = {
  automatic: { badge: 'text-ink', label: 'Automatic' },
  boot: { badge: '', label: 'Boot' },
  system: { badge: '', label: 'System' },
  manual: { badge: '', label: 'Manual' },
  disabled: { badge: 'text-ink-faint', label: 'Disabled' },
  unknown: { badge: 'text-ink-faint', label: 'Unknown' },
};

export function ServicesPage() {
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'all' | 'running' | 'stopped' | 'paused'>('all');
  const [startType, setStartType] = useState<'all' | 'automatic' | 'manual' | 'disabled'>('all');
  const [page, setPage] = useState(1);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const canQuery = useConnection((state) => state.canQuery);
  const linkStatus = useConnection((state) => state.status);

  const servicesQuery = useQuery({
    queryKey: ['services', search, status, startType, page],
    queryFn: ({ signal }) =>
      api.services(
        { page, pageSize: PAGE_SIZE, search: search || undefined, status, startType },
        signal,
      ),
    enabled: canQuery,
    refetchInterval: canQuery ? 30000 : false,
    retry: 1,
  });

  const data = servicesQuery.data;
  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const authIssue =
    linkStatus === 'unauthorized' || (servicesQuery.error instanceof ApiError && servicesQuery.error.kind === 'auth');
  const hasFilters = search !== '' || status !== 'all' || startType !== 'all';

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

  const resetFilters = () => {
    setDraft('');
    setSearch('');
    setStatus('all');
    setStartType('all');
    setPage(1);
  };

  return (
    <div className="page-shell">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Services</h2>
          <p className="text-xs text-ink-muted">Windows services, read-only inventory</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <form onSubmit={submitSearch} className="flex items-center gap-1.5">
            <div className="inset-well flex h-7 w-52 items-center gap-1.5 px-2">
              <Search size={12} className="shrink-0 text-ink-muted" aria-hidden="true" />
              <input
                ref={searchInputRef}
                value={draft}
                onChange={(event) => {
                  const next = event.target.value;
                  setDraft(next);
                  if (next === '' && search !== '') {
                    setSearch('');
                    setPage(1);
                  }
                }}
                placeholder="Service name"
                aria-label="Search services"
                className="min-w-0 flex-1 bg-transparent text-xs text-ink outline-none placeholder:text-ink-faint"
              />
              {(draft.length > 0 || search.length > 0) && (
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
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void servicesQuery.refetch()}
            iconLeft={
              <RefreshCw
                size={12}
                className={servicesQuery.isFetching ? 'animate-spin' : undefined}
                aria-hidden="true"
              />
            }
            aria-label="Refresh services"
          >
            Refresh
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <MetricTile
          label="Total services"
          value={data ? number(data.summary?.total ?? total) : '—'}
          loading={servicesQuery.isLoading}
        />
        <MetricTile
          label="Running"
          value={data?.summary ? number(data.summary.running) : '—'}
          accent={data?.summary ? 'ok' : null}
          loading={servicesQuery.isLoading}
        />
        <MetricTile
          label="Stopped"
          value={data?.summary ? number(data.summary.stopped) : '—'}
          loading={servicesQuery.isLoading}
        />
        <MetricTile
          label="Filtered"
          value={data ? number(total) : '—'}
          hint="current query"
          loading={servicesQuery.isLoading}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl
          value={status}
          onChange={(next) => {
            setStatus(next);
            setPage(1);
          }}
          ariaLabel="Service status filter"
          options={[
            { value: 'all', label: 'All' },
            { value: 'running', label: 'Running' },
            { value: 'stopped', label: 'Stopped' },
            { value: 'paused', label: 'Paused' },
          ]}
        />
        <SegmentedControl
          value={startType}
          onChange={(next) => {
            setStartType(next);
            setPage(1);
          }}
          ariaLabel="Service start type filter"
          options={[
            { value: 'all', label: 'Any start' },
            { value: 'automatic', label: 'Automatic' },
            { value: 'manual', label: 'Manual' },
            { value: 'disabled', label: 'Disabled' },
          ]}
        />
      </div>

      <Panel
        title="Service inventory"
        subtitle={data ? `Page ${page} of ${totalPages}` : servicesQuery.isLoading ? 'Loading…' : 'Unavailable'}
        bodyClassName="p-0"
      >
        {servicesQuery.isLoading ? (
          <div className="divide-y divide-line p-3" role="status" aria-busy="true" aria-label="Loading services">
            {Array.from({ length: 8 }, (_, index) => (
              <div key={index} className="flex items-center justify-between gap-4 py-2 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="skeleton h-3.5 w-44 max-w-full rounded-control" />
                  <div className="skeleton h-2.5 w-28 max-w-full rounded-control" />
                </div>
                <div className="skeleton h-4 w-16 rounded-control" />
                <div className="skeleton hidden h-4 w-16 rounded-control sm:block" />
                <div className="skeleton hidden h-3 w-10 rounded-control md:block" />
                <div className="skeleton hidden h-3 w-24 rounded-control md:block" />
              </div>
            ))}
          </div>
        ) : authIssue || servicesQuery.isError ? (
          <ErrorState
            title={authIssue ? 'Authentication required' : 'Cannot load services'}
            detail={
              authIssue
                ? 'Add a valid access token in Settings, then retry. Service inventory needs authentication.'
                : errorMessage(servicesQuery.error)
            }
            onRetry={() => void servicesQuery.refetch()}
          />
        ) : items.length === 0 ? (
          <EmptyState
            title="No matching services"
            detail={
              search
                ? `No service matches “${search}” for the active filters.`
                : 'No service matches this search and filter.'
            }
            action={
              hasFilters ? (
                <Button size="sm" variant="secondary" onClick={resetFilters}>
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="max-h-[620px] overflow-auto">
            <table className="w-full min-w-[760px] text-xs">
              <thead>
                <tr className="text-left text-[10px] font-medium text-ink-faint">
                  {COLUMNS.map((column) => (
                    <th
                      key={column.label}
                      className={`sticky-th px-3 py-2 font-medium ${column.align === 'right' ? 'text-right' : ''}`}
                    >
                      {column.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {items.map((service) => (
                  <ServiceRow key={service.name} service={service} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <div className="flex items-center justify-between gap-3 text-xs text-ink-muted">
        <span className="tnum">
          {data ? `${items.length} shown · ${number(total)} match` : '—'}
        </span>
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            disabled={page <= 1}
            onClick={() => setPage((value) => Math.max(1, value - 1))}
          >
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
    </div>
  );
}

function ServiceRow({ service }: { service: ServiceEntry }) {
  const statusStyle = SERVICE_STATUS_STYLE[service.status];
  const startStyle = SERVICE_START_STYLE[service.startType];
  const displayTitle = service.description
    ? `${service.displayName} — ${service.description}`
    : service.displayName;

  return (
    <tr className="border-b border-line transition-colors duration-100 last:border-0 hover:bg-inset">
      <td className="max-w-[360px] px-3 py-1.5">
        <span className="block truncate font-medium text-ink" title={displayTitle}>
          {service.displayName}
        </span>
        <span className="block truncate text-[10px] text-ink-faint" title={service.name}>
          {service.name}
        </span>
      </td>
      <td className="px-3 py-1.5">
        <span className={`badge ${statusStyle.badge}`}>
          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusStyle.dot}`} aria-hidden="true" />
          {statusStyle.label}
        </span>
      </td>
      <td className="px-3 py-1.5">
        <span className={`badge ${startStyle.badge}`}>{startStyle.label}</span>
      </td>
      <td className="px-3 py-1.5 text-right tnum text-ink-muted">
        {service.pid === null ? '—' : service.pid}
      </td>
      <td
        className="max-w-[180px] truncate px-3 py-1.5 text-ink-muted"
        title={service.account ?? undefined}
      >
        {service.account ?? '—'}
      </td>
    </tr>
  );
}
