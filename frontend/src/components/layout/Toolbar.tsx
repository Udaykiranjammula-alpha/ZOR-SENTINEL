import { useEffect, useState } from 'react';
import { useConnection } from '../../lib/store/telemetry';
import { usePreferences } from '../../lib/store/preferences';
import { useRoute } from '../../lib/router';
import { NAV_ITEMS } from '../../lib/navigation';
import { useNow } from '../../lib/hooks/useEnvironment';
import { Search, Moon, Sun, Monitor, Menu, Wifi, WifiOff, AlertTriangle } from 'lucide-react';
import { CommandPalette } from './CommandPalette';

export function Toolbar({ onMenu }: { onMenu: () => void }) {
  const route = useRoute();
  const item = NAV_ITEMS.find((entry) => entry.path === route.path) ?? NAV_ITEMS[0]!;
  const status = useConnection((state) => state.status);
  const lastFrameAt = useConnection((state) => state.lastFrameAt);
  const now = useNow(1000);
  const appearance = usePreferences((state) => state.appearance);
  const setAppearance = usePreferences((state) => state.setAppearance);
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const statusLabel =
    status === 'live'
      ? 'Live'
      : status === 'stale'
        ? 'Stale'
        : status === 'connecting'
          ? 'Connecting'
          : status === 'unauthorized'
            ? 'Unauthorized'
            : 'Offline';
  const statusColor =
    status === 'live' ? 'text-ok' : status === 'stale' ? 'text-warn' : status === 'unauthorized' ? 'text-bad' : 'text-ink-muted';

  const age = lastFrameAt ? Math.max(0, Math.round((now - lastFrameAt) / 1000)) : null;

  return (
    <>
      <header className="flex h-[44px] shrink-0 items-center gap-3 border-b border-line bg-canvas/80 px-4 backdrop-blur">
        <button
          type="button"
          className="flex items-center gap-2 text-ink-muted lg:hidden"
          onClick={onMenu}
          aria-label="Open navigation"
        >
          <Menu size={16} />
        </button>
        <h1 className="text-[15px] font-semibold text-ink">{item.label}</h1>

        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="hidden h-7 w-52 items-center gap-2 rounded-control border border-line bg-surface px-2.5 text-xs text-ink-muted transition-colors hover:border-line-strong hover:text-ink sm:flex"
          >
            <Search size={13} />
            <span className="flex-1 text-left">Search pages…</span>
            <kbd className="rounded bg-inset px-1 py-0.5 text-[10px] font-medium">⌘K</kbd>
          </button>

          <div className={`flex items-center gap-1.5 rounded-control border border-line bg-surface px-2.5 py-1 text-[11px] font-medium shadow-[0_1px_1px_rgba(0,0,0,0.03)] transition-colors ${statusColor}`}>
            {status === 'live' ? (
              <span className="flex items-center gap-1.5">
                <span className="live-dot h-1.5 w-1.5 rounded-full bg-ok" aria-hidden="true" />
                <Wifi size={12} />
              </span>
            ) : status === 'stale' ? (
              <AlertTriangle size={12} />
            ) : (
              <WifiOff size={12} />
            )}
            <span className="tnum">{statusLabel}</span>
            {age !== null && status !== 'live' && <span className="text-ink-faint">· {age}s</span>}
          </div>

          <div className="flex items-center rounded-control border border-line bg-surface p-0.5">
            {(['system', 'light', 'dark'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setAppearance(mode)}
                aria-pressed={appearance === mode}
                className={`flex h-6 w-6 items-center justify-center rounded-[4px] transition-colors ${
                  appearance === mode ? 'bg-selection text-ink' : 'text-ink-muted hover:text-ink'
                }`}
                aria-label={`${mode} appearance`}
              >
                {mode === 'system' ? <Monitor size={12} /> : mode === 'light' ? <Sun size={12} /> : <Moon size={12} />}
              </button>
            ))}
          </div>
        </div>
      </header>

      {paletteOpen && <CommandPalette onClose={() => setPaletteOpen(false)} />}
    </>
  );
}

