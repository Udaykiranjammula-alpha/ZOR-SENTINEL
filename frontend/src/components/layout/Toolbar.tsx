import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useConnection, useTelemetry } from '../../lib/store/telemetry';
import { usePreferences } from '../../lib/store/preferences';
import { useRoute } from '../../lib/router';
import { itemForPath } from '../../lib/navigation';
import { clockTime } from '../../lib/format';
import { useNow } from '../../lib/hooks/useEnvironment';
import { Search, Moon, Sun, Monitor, Menu, Wifi, WifiOff, AlertTriangle, Loader2 } from 'lucide-react';
import { CommandPalette } from './CommandPalette';

function getShortcutHint(): string {
  if (typeof navigator === 'undefined') return 'Ctrl K';
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.userAgentData?.platform ?? navigator.platform ?? navigator.userAgent;
  return /mac|iphone|ipad|ipod/i.test(platform) ? '⌘K' : 'Ctrl K';
}

export function Toolbar({ onMenu }: { onMenu: () => void }) {
  const route = useRoute();
  const item = itemForPath(route.path);
  const status = useConnection((state) => state.status);
  const detail = useConnection((state) => state.detail);
  const lastFrameAt = useConnection((state) => state.lastFrameAt);
  const framesReceived = useConnection((state) => state.framesReceived);
  const sequence = useTelemetry((state) => state.snapshot?.sequence ?? null);
  const now = useNow(1000);
  const appearance = usePreferences((state) => state.appearance);
  const setAppearance = usePreferences((state) => state.setAppearance);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const openerRef = useRef<HTMLElement | null>(null);
  const shortcutHint = useMemo(() => getShortcutHint(), []);

  const restoreFocus = useCallback(() => {
    const opener = openerRef.current;
    openerRef.current = null;
    if (!opener) return;
    requestAnimationFrame(() => {
      if (opener.isConnected) opener.focus();
    });
  }, []);

  const openPalette = useCallback((opener?: HTMLElement | null) => {
    openerRef.current =
      opener ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setPaletteOpen(true);
  }, []);

  const closePalette = useCallback(() => {
    setPaletteOpen(false);
    restoreFocus();
  }, [restoreFocus]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === 'k'
      ) {
        event.preventDefault();
        if (paletteOpen) {
          closePalette();
        } else {
          openPalette();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [paletteOpen, openPalette, closePalette]);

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
    status === 'live'
      ? 'text-ok'
      : status === 'stale'
        ? 'text-warn'
        : status === 'unauthorized'
          ? 'text-bad'
          : 'text-ink-muted';

  const age = lastFrameAt !== null ? Math.max(0, Math.round((now - lastFrameAt) / 1000)) : null;

  const statusTitle = useMemo(() => {
    const parts = [detail ? `${statusLabel}: ${detail}` : statusLabel];
    if (sequence !== null) parts.push(`Seq #${sequence}`);
    if (lastFrameAt !== null && age !== null) {
      const ageText = age < 2 ? 'just now' : `${age}s ago`;
      parts.push(`Last frame ${ageText} (${clockTime(lastFrameAt)})`);
    } else if (framesReceived === 0 && status !== 'unauthorized') {
      parts.push('Waiting for telemetry frames');
    }
    return parts.join(' · ');
  }, [age, detail, framesReceived, lastFrameAt, sequence, status, statusLabel]);

  return (
    <>
      <header className="flex h-[var(--toolbar-height)] shrink-0 items-center gap-3 border-b border-line bg-canvas px-4">
        <button
          type="button"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-ink-muted transition-colors hover:bg-inset hover:text-ink lg:hidden"
          onClick={onMenu}
          aria-label="Open navigation"
        >
          <Menu size={16} />
        </button>
        <h1 className="min-w-0 truncate text-[15px] font-semibold text-ink">{item.label}</h1>

        <div className="ml-auto flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={(event) => openPalette(event.currentTarget)}
            className="flex h-7 w-7 items-center justify-center rounded-control border border-line bg-surface text-ink-muted transition-colors hover:border-line-strong hover:text-ink sm:hidden"
            aria-label="Search pages, metrics, actions"
            title={`Search (${shortcutHint})`}
          >
            <Search size={13} />
          </button>

          <button
            type="button"
            onClick={(event) => openPalette(event.currentTarget)}
            className="hidden h-7 w-52 items-center gap-2 rounded-control border border-line bg-surface px-2.5 text-xs text-ink-muted transition-colors hover:border-line-strong hover:text-ink sm:flex"
          >
            <Search size={13} className="shrink-0" />
            <span className="min-w-0 flex-1 truncate text-left">Search pages…</span>
            <kbd className="shrink-0 rounded bg-inset px-1.5 py-0.5 text-[10px] font-medium text-ink-muted">
              {shortcutHint}
            </kbd>
          </button>

          <div
            title={statusTitle}
            aria-label={`Connection status: ${statusTitle}`}
            className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-control border border-line bg-surface px-2.5 py-1 text-[11px] font-medium shadow-[0_1px_1px_rgba(0,0,0,0.03)] transition-colors ${statusColor}`}
          >
            {status === 'live' ? (
              <span className="flex items-center gap-1.5" aria-hidden="true">
                <span className="live-dot h-1.5 w-1.5 rounded-full bg-ok" />
                <Wifi size={12} />
              </span>
            ) : status === 'stale' ? (
              <AlertTriangle size={12} aria-hidden="true" />
            ) : status === 'connecting' ? (
              <Loader2 size={12} className="animate-spin" aria-hidden="true" />
            ) : (
              <WifiOff size={12} aria-hidden="true" />
            )}
            <span className="tnum">{statusLabel}</span>
            {age !== null && status !== 'live' && <span className="tnum text-ink-faint">· {age}s</span>}
          </div>

          <div
            role="group"
            aria-label="Appearance"
            className="flex shrink-0 items-center rounded-control border border-line bg-surface p-0.5"
          >
            {(['system', 'light', 'dark'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setAppearance(mode)}
                aria-pressed={appearance === mode}
                title={`${mode.charAt(0).toUpperCase()}${mode.slice(1)} appearance`}
                className={`flex h-6 w-6 items-center justify-center rounded-[4px] transition-colors ${
                  appearance === mode ? 'bg-selection text-ink shadow-sm' : 'text-ink-muted hover:text-ink'
                }`}
                aria-label={`${mode} appearance`}
              >
                {mode === 'system' ? <Monitor size={12} /> : mode === 'light' ? <Sun size={12} /> : <Moon size={12} />}
              </button>
            ))}
          </div>
        </div>
      </header>

      {paletteOpen && <CommandPalette onClose={closePalette} />}
    </>
  );
}
