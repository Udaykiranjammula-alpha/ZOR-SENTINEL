import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw, Search } from 'lucide-react';
import { api, errorMessage, ApiError } from '../../lib/api/client';
import { useConnection } from '../../lib/store/telemetry';
import { Button } from '../ui/Button';
import { Panel } from '../ui/Panel';
import { EmptyState, ErrorState } from '../ui/EmptyState';
import { SegmentedControl } from '../ui/SegmentedControl';
import { MetricTile } from '../ui/MetricTile';
import { number } from '../../lib/format';

const PAGE_SIZE = 100;

export function ServicesPage() {
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'all' | 'running' | 'stopped' | 'paused'>('all');
  const [startType, setStartType] = useState<'all' | 'automatic' | 'manual' | 'disabled'>('all');
  const [page, setPage] = useState(1);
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

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Services</h2>
          <p className="text-xs text-ink-muted">Windows services, read-only inventory</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              setSearch(draft.trim());
              setPage(1);
            }}
            className="flex items-center gap-1.5"
          >
            <label className="inset-well flex h-7 items-center gap-1.5 px-2">
              <Search size={12} className="text-ink-muted" />
              <input
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder="Service name"
                aria-label="Search services"
                className="w-40 bg-transparent text-xs text-ink outline-none placeholder:text-ink-faint"
              />
            </label>
            <Button type="submit" size="sm">
              Search
            </Button>
          </form>
          <Button
            size="sm"
            onClick={() => void servicesQuery.refetch()}
            iconLeft={<RefreshCw size={12} />}
            aria-label="Refresh services"
          >
            Refresh
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <MetricTile label="Total services" value={data?.summary ? number(data.summary.total) : number(total)} />
        <MetricTile label="Running" value={data?.summary ? number(data.summary.running) : '—'} accent="ok" />
        <MetricTile label="Stopped" value={data?.summary ? number(data.summary.stopped) : '—'} />
        <MetricTile label="Filtered" value={number(total)} hint="current query" />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl
          value={status}
          onChange={(next) => {
            setStatus(next);
            setPage(1);
          }}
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
          options={[
            { value: 'all', label: 'Any start' },
            { value: 'automatic', label: 'Automatic' },
            { value: 'manual', label: 'Manual' },
            { value: 'disabled', label: 'Disabled' },
          ]}
        />
      </div>

      <Panel title="Service inventory" subtitle={data ? `Page ${page} of ${totalPages}` : 'Unavailable'} dense>
        {servicesQuery.isLoading ? (
          <div className="space-y-1.5 p-3">
            {Array.from({ length: 8 }, (_, index) => (
              <div key={index} className="skeleton h-7 rounded-control" />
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
          <EmptyState title="No matching services" detail="No service matches this search and filter." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-xs">
              <thead>
                <tr className="border-b border-line text-left text-[10px] font-medium text-ink-faint">
                  <th className="px-3 py-2 font-medium">Service</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium">Start</th>
                  <th className="px-3 py-2 text-right font-medium">PID</th>
                  <th className="px-3 py-2 font-medium">Account</th>
                </tr>
              </thead>
              <tbody>
                {items.map((service) => (
                  <tr key={service.name} className="border-b border-line last:border-0 hover:bg-inset">
                    <td className="max-w-[360px] px-3 py-1.5">
                      <span className="block truncate font-medium text-ink">{service.displayName}</span>
                      <span className="block truncate text-[10px] text-ink-faint">{service.name}</span>
                    </td>
                    <td className="px-3 py-1.5">
                      <span
                        className={`badge ${service.status === 'running' ? 'ok' : service.status === 'stopped' ? '' : 'warn'}`}
                      >
                        {service.status}
                      </span>
                    </td>
                    <td className="px-3 py-1.5 text-ink-muted">{service.startType}</td>
                    <td className="px-3 py-1.5 text-right tnum text-ink-muted">
                      {service.pid === null ? '—' : service.pid}
                    </td>
                    <td className="max-w-[180px] truncate px-3 py-1.5 text-ink-muted">{service.account ?? '—'}</td>
                  </tr>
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
          <Button size="sm" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>
            Previous
          </Button>
          <span className="tnum px-1">
            {page} / {totalPages}
          </span>
          <Button
            size="sm"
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
