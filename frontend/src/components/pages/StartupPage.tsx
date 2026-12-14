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

export function StartupPage() {
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [scope, setScope] = useState<'all' | 'user' | 'machine'>('all');
  const [enabled, setEnabled] = useState<'all' | 'true' | 'false'>('all');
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

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Startup</h2>
          <p className="text-xs text-ink-muted">Applications and tasks that start with Windows · read-only</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              setSearch(draft.trim());
            }}
            className="flex items-center gap-1.5"
          >
            <label className="inset-well flex h-7 items-center gap-1.5 px-2">
              <Search size={12} className="text-ink-muted" />
              <input
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder="Name or command"
                aria-label="Search startup items"
                className="w-44 bg-transparent text-xs text-ink outline-none placeholder:text-ink-faint"
              />
            </label>
            <Button type="submit" size="sm">
              Search
            </Button>
          </form>
          <Button
            size="sm"
            onClick={() => void startupQuery.refetch()}
            iconLeft={<RefreshCw size={12} />}
            aria-label="Refresh startup items"
          >
            Refresh
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <MetricTile label="Items" value={startupQuery.isSuccess ? number(items.length) : '—'} />
        <MetricTile label="Enabled" value={startupQuery.isSuccess ? number(enabledCount) : '—'} accent="ok" />
        <MetricTile label="Disabled" value={startupQuery.isSuccess ? number(items.length - enabledCount) : '—'} />
        <MetricTile label="Scope" value={scope === 'all' ? 'All users' : scope} hint="filter" />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl
          value={scope}
          onChange={setScope}
          options={[
            { value: 'all', label: 'All scopes' },
            { value: 'user', label: 'Current user' },
            { value: 'machine', label: 'All users' },
          ]}
        />
        <SegmentedControl
          value={enabled}
          onChange={setEnabled}
          options={[
            { value: 'all', label: 'All' },
            { value: 'true', label: 'Enabled' },
            { value: 'false', label: 'Disabled' },
          ]}
        />
      </div>

      <Panel title="Startup items" subtitle="Read-only inventory" dense>
        {startupQuery.isLoading ? (
          <div className="space-y-1.5 p-3">
            {Array.from({ length: 6 }, (_, index) => (
              <div key={index} className="skeleton h-7 rounded-control" />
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
            title="No startup items"
            detail="The agent reported no Run entries or Startup-folder items for this filter."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-xs">
              <thead>
                <tr className="border-b border-line text-left text-[10px] font-medium text-ink-faint">
                  <th className="px-3 py-2 font-medium">Name</th>
                  <th className="px-3 py-2 font-medium">Command</th>
                  <th className="px-3 py-2 font-medium">Publisher</th>
                  <th className="px-3 py-2 font-medium">Scope</th>
                  <th className="px-3 py-2 font-medium">State</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id} className="border-b border-line last:border-0 hover:bg-inset">
                    <td className="max-w-[220px] px-3 py-1.5">
                      <span className="block truncate font-medium text-ink">{item.name}</span>
                      <span className="block truncate text-[10px] text-ink-faint">{item.location ?? '—'}</span>
                    </td>
                    <td className="max-w-[320px] truncate px-3 py-1.5 font-mono text-[11px] text-ink-muted" title={item.command ?? ''}>
                      {item.command ?? '—'}
                    </td>
                    <td className="max-w-[150px] truncate px-3 py-1.5 text-ink-muted">{item.publisher ?? '—'}</td>
                    <td className="px-3 py-1.5 text-ink-muted">{item.scope === 'unknown' ? '—' : item.scope}</td>
                    <td className="px-3 py-1.5">
                      <span className={`badge ${item.enabled ? 'ok' : ''}`}>{item.enabled ? 'enabled' : 'disabled'}</span>
                    </td>
                  </tr>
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
