import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw, Search, X } from 'lucide-react';
import { api, errorMessage, ApiError } from '../../lib/api/client';
import type { StartupEntry } from '../../lib/api/types';
import { useConnection } from '../../lib/store/telemetry';
import { Button } from '../ui/Button';
import { Panel } from '../ui/Panel';
import { EmptyState, ErrorState } from '../ui/EmptyState';
import { SegmentedControl } from '../ui/SegmentedControl';
import { MetricTile } from '../ui/MetricTile';
import { number } from '../../lib/format';

type ScopeFilter = 'all' | 'user' | 'machine';

const SCOPE_LABELS: Record<ScopeFilter, string> = {
  all: 'All scopes',
  user: 'Current user',
  machine: 'All users',
};

const COLUMNS = ['Name', 'Command', 'Publisher', 'Scope', 'State'] as const;

export function StartupPage() {
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [scope, setScope] = useState<ScopeFilter>('all');
  const [enabled, setEnabled] = useState<'all' | 'true' | 'false'>('all');
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const canQuery = useConnection((state) => state.canQuery);
  const linkStatus = useConnection((state) => state.status);

  const startupQuery = useQuery({
    queryKey: ['startup', search, scope, enabled],
    queryFn: ({ signal }) => api.startup({ search: search || undefined, scope, enabled }, signal),
    enabled: canQuery,
    refetchInterval: canQuery ? 60000 : false,
    retry: 1,
  });

  const items = startupQuery.data ?? [];
  const authIssue =
    linkStatus === 'unauthorized' || (startupQuery.error instanceof ApiError && startupQuery.error.kind === 'auth');
  const enabledCount = items.filter((item) => item.enabled).length;
  const hasFilters = search !== '' || scope !== 'all' || enabled !== 'all';

  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    setSearch(draft.trim());
  };

  const clearSearch = () => {
    setDraft('');
    setSearch('');
    searchInputRef.current?.focus();
  };

  const resetFilters = () => {
    setDraft('');
    setSearch('');
    setScope('all');
    setEnabled('all');
  };

  return (
    <div className="page-shell">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Startup</h2>
          <p className="text-xs text-ink-muted">Applications and tasks that start with Windows · read-only</p>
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
                  if (next === '' && search !== '') setSearch('');
                }}
                placeholder="Name or command"
                aria-label="Search startup items"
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
            onClick={() => void startupQuery.refetch()}
            iconLeft={
              <RefreshCw
                size={12}
                className={startupQuery.isFetching ? 'animate-spin' : undefined}
                aria-hidden="true"
              />
            }
            aria-label="Refresh startup items"
          >
            Refresh
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <MetricTile
          label="Items"
          value={startupQuery.isSuccess ? number(items.length) : '—'}
          loading={startupQuery.isLoading}
        />
        <MetricTile
          label="Enabled"
          value={startupQuery.isSuccess ? number(enabledCount) : '—'}
          accent={startupQuery.isSuccess ? 'ok' : null}
          loading={startupQuery.isLoading}
        />
        <MetricTile
          label="Disabled"
          value={startupQuery.isSuccess ? number(items.length - enabledCount) : '—'}
          loading={startupQuery.isLoading}
        />
        <MetricTile label="Scope" value={SCOPE_LABELS[scope]} hint="filter" />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl
          value={scope}
          onChange={setScope}
          ariaLabel="Startup scope filter"
          options={[
            { value: 'all', label: 'All scopes' },
            { value: 'user', label: 'Current user' },
            { value: 'machine', label: 'All users' },
          ]}
        />
        <SegmentedControl
          value={enabled}
          onChange={setEnabled}
          ariaLabel="Startup state filter"
          options={[
            { value: 'all', label: 'All' },
            { value: 'true', label: 'Enabled' },
            { value: 'false', label: 'Disabled' },
          ]}
        />
      </div>

      <Panel
        title="Startup items"
        subtitle={
          startupQuery.isSuccess
            ? `${number(items.length)} item(s) · read-only`
            : startupQuery.isLoading
              ? 'Loading…'
              : 'Read-only inventory'
        }
        bodyClassName="p-0"
      >
        {startupQuery.isLoading ? (
          <div className="divide-y divide-line p-3" role="status" aria-busy="true" aria-label="Loading startup items">
            {Array.from({ length: 6 }, (_, index) => (
              <div key={index} className="flex items-center justify-between gap-4 py-2 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="skeleton h-3.5 w-40 max-w-full rounded-control" />
                  <div className="skeleton h-2.5 w-52 max-w-full rounded-control" />
                </div>
                <div className="skeleton hidden h-3 w-48 rounded-control md:block" />
                <div className="skeleton hidden h-3 w-24 rounded-control sm:block" />
                <div className="skeleton hidden h-4 w-20 rounded-control sm:block" />
                <div className="skeleton h-4 w-16 rounded-control" />
              </div>
            ))}
          </div>
        ) : authIssue || startupQuery.isError ? (
          <ErrorState
            title={authIssue ? 'Authentication required' : 'Cannot load startup items'}
            detail={
              authIssue
                ? 'Add a valid access token in Settings, then retry. Startup inventory needs authentication.'
                : errorMessage(startupQuery.error)
            }
            onRetry={() => void startupQuery.refetch()}
          />
        ) : items.length === 0 ? (
          <EmptyState
            title={hasFilters ? 'No matching startup items' : 'No startup items'}
            detail={
              search
                ? `No startup entry matches “${search}” for the active filters.`
                : 'The agent reported no Run entries or Startup-folder items for this filter.'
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
                  {COLUMNS.map((label) => (
                    <th key={label} className="sticky-th px-3 py-2 font-medium">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <StartupRow key={item.id} item={item} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <p className="text-[11px] text-ink-faint">
        Startup items are read-only in this release. Disabling entries needs a write API and administrator
        confirmation, which the agent does not expose yet.
      </p>
    </div>
  );
}

function StartupRow({ item }: { item: StartupEntry }) {
  const scopeLabel = item.scope === 'unknown' ? null : SCOPE_LABELS[item.scope];

  return (
    <tr className="border-b border-line transition-colors duration-100 last:border-0 hover:bg-inset">
      <td className="max-w-[240px] px-3 py-1.5">
        <span className="block truncate font-medium text-ink" title={item.name}>
          {item.name}
        </span>
        <span className="block truncate text-[10px] text-ink-faint" title={item.location ?? undefined}>
          {item.location ?? '—'}
        </span>
      </td>
      <td
        className="max-w-[340px] truncate px-3 py-1.5 font-mono text-[11px] text-ink-muted"
        title={item.command ?? undefined}
      >
        {item.command ?? '—'}
      </td>
      <td className="max-w-[160px] truncate px-3 py-1.5 text-ink-muted" title={item.publisher ?? undefined}>
        {item.publisher ?? '—'}
      </td>
      <td className="px-3 py-1.5">
        {scopeLabel ? (
          <span className="badge" title={scopeLabel}>
            {scopeLabel}
          </span>
        ) : (
          <span className="text-ink-faint">—</span>
        )}
      </td>
      <td className="px-3 py-1.5">
        <span className={`badge ${item.enabled ? 'ok' : ''}`}>
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${item.enabled ? 'bg-ok' : 'bg-ink-faint'}`}
            aria-hidden="true"
          />
          {item.enabled ? 'Enabled' : 'Disabled'}
        </span>
      </td>
    </tr>
  );
}
