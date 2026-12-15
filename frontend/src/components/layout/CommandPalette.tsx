import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowRight, Gauge, Monitor, Moon, PanelLeft, Search, Sun, X, type LucideIcon } from 'lucide-react';
import { NAV_ITEMS } from '../../lib/navigation';
import { navigate } from '../../lib/router';
import { bytes, celsius, percent } from '../../lib/format';
import { usePreferences } from '../../lib/store/preferences';
import { useTelemetry } from '../../lib/store/telemetry';
import { PAGE_ICONS, trapDialogTab } from './Sidebar';

interface CommandPaletteProps {
  onClose: () => void;
}

interface PaletteItem {
  id: string;
  kind: 'page' | 'metric' | 'action';
  title: string;
  description: string;
  keywords: string;
  badge?: string | null;
  icon: LucideIcon;
  onSelect: () => void;
}

export function CommandPalette({ onClose }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const reduceMotion = usePreferences((state) => state.reduceMotion);
  const appearance = usePreferences((state) => state.appearance);
  const sidebarCollapsed = usePreferences((state) => state.sidebarCollapsed);
  const setAppearance = usePreferences((state) => state.setAppearance);
  const toggleSidebar = usePreferences((state) => state.toggleSidebar);
  const snapshot = useTelemetry((state) => state.snapshot);

  const [entered, setEntered] = useState(() => reduceMotion);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const listboxId = useId();
  const optionId = (id: string) => `${listboxId}-opt-${id}`;

  useEffect(() => {
    inputRef.current?.focus();
    if (reduceMotion) {
      setEntered(true);
      return;
    }
    const raf = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(raf);
  }, [reduceMotion]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key === 'Tab') {
        trapDialogTab(dialogRef.current, event);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const allItems = useMemo<PaletteItem[]>(() => {
    const pages: PaletteItem[] = NAV_ITEMS.map((item) => ({
      id: `page-${item.id}`,
      kind: 'page',
      title: item.label,
      description: item.description,
      keywords: `${item.group} ${item.path}`,
      badge: item.shortcut,
      icon: PAGE_ICONS[item.id],
      onSelect: () => {
        navigate(item.path);
        onClose();
      },
    }));

    const metrics: PaletteItem[] = [];
    if (snapshot) {
      const cpuTemp =
        snapshot.thermal.sensors.find((sensor) => sensor.kind === 'cpu')?.temperatureC ??
        snapshot.thermal.sensors.find((sensor) => sensor.label.toLowerCase().includes('package'))?.temperatureC ??
        null;
      const gpuUtils = (snapshot.gpu?.adapters ?? [])
        .map((adapter) => adapter.utilizationPercent)
        .filter((value): value is number => value !== null);
      const gpuMax = gpuUtils.length > 0 ? Math.max(...gpuUtils) : null;

      metrics.push(
        {
          id: 'metric-cpu',
          kind: 'metric',
          title: 'CPU load',
          description: snapshot.host.cpuModel ?? 'Processor utilization',
          keywords: 'cpu utilization usage processor metric',
          badge: percent(snapshot.cpu.usagePercent, 1),
          icon: PAGE_ICONS.processor,
          onSelect: () => {
            navigate('/processor');
            onClose();
          },
        },
        {
          id: 'metric-memory',
          kind: 'metric',
          title: 'Memory used',
          description: 'Physical RAM allocation',
          keywords: 'ram memory used pressure metric',
          badge:
            snapshot.memory.totalBytes !== null
              ? `${bytes(snapshot.memory.usedBytes)} / ${bytes(snapshot.memory.totalBytes)}`
              : bytes(snapshot.memory.usedBytes),
          icon: PAGE_ICONS.memory,
          onSelect: () => {
            navigate('/memory');
            onClose();
          },
        },
        {
          id: 'metric-cpu-temp',
          kind: 'metric',
          title: 'CPU temperature',
          description: 'Thermal package sensor',
          keywords: 'temperature thermal celsius heat sensor metric',
          badge: celsius(cpuTemp, 1),
          icon: PAGE_ICONS.thermals,
          onSelect: () => {
            navigate('/thermals');
            onClose();
          },
        },
      );

      if (snapshot.gpu && snapshot.gpu.adapters.length > 0) {
        metrics.push({
          id: 'metric-gpu',
          kind: 'metric',
          title: 'GPU load',
          description: snapshot.gpu.adapters[0]?.name ?? 'Graphics adapter',
          keywords: 'gpu graphics vram utilization metric',
          badge: percent(gpuMax, 1),
          icon: PAGE_ICONS.graphics,
          onSelect: () => {
            navigate('/graphics');
            onClose();
          },
        });
      }

      if (snapshot.battery) {
        metrics.push({
          id: 'metric-battery',
          kind: 'metric',
          title: 'Battery charge',
          description: snapshot.battery.name ?? 'Power status',
          keywords: 'battery charge power wattage metric',
          badge: percent(snapshot.battery.percent, 0),
          icon: PAGE_ICONS.battery,
          onSelect: () => {
            navigate('/battery');
            onClose();
          },
        });
      }

      metrics.push({
        id: 'metric-host',
        kind: 'metric',
        title: snapshot.host.hostname,
        description: `${snapshot.host.os}${snapshot.host.osVersion ? ` ${snapshot.host.osVersion}` : ''}`,
        keywords: 'host machine system os overview metric',
        badge: 'Host',
        icon: Gauge,
        onSelect: () => {
          navigate('/');
          onClose();
        },
      });
    }

    const actions: PaletteItem[] = [
      {
        id: 'action-theme-dark',
        kind: 'action',
        title: 'Dark appearance',
        description: 'Switch interface to dark theme',
        keywords: 'theme appearance dark mode action',
        badge: appearance === 'dark' ? 'Active' : 'Action',
        icon: Moon,
        onSelect: () => {
          setAppearance('dark');
          onClose();
        },
      },
      {
        id: 'action-theme-light',
        kind: 'action',
        title: 'Light appearance',
        description: 'Switch interface to light theme',
        keywords: 'theme appearance light mode action',
        badge: appearance === 'light' ? 'Active' : 'Action',
        icon: Sun,
        onSelect: () => {
          setAppearance('light');
          onClose();
        },
      },
      {
        id: 'action-theme-system',
        kind: 'action',
        title: 'System appearance',
        description: 'Match operating system theme',
        keywords: 'theme appearance system auto mode action',
        badge: appearance === 'system' ? 'Active' : 'Action',
        icon: Monitor,
        onSelect: () => {
          setAppearance('system');
          onClose();
        },
      },
      {
        id: 'action-toggle-sidebar',
        kind: 'action',
        title: sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar',
        description: 'Toggle primary navigation rail width',
        keywords: 'sidebar rail collapse expand layout action',
        badge: 'Action',
        icon: PanelLeft,
        onSelect: () => {
          toggleSidebar();
          onClose();
        },
      },
    ];

    return [...pages, ...metrics, ...actions];
  }, [appearance, onClose, setAppearance, sidebarCollapsed, snapshot, toggleSidebar]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems.filter((item) => item.kind !== 'metric');
    return allItems
      .filter(
        (item) =>
          item.title.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q) ||
          item.keywords.toLowerCase().includes(q),
      )
      .sort((a, b) => {
        const rank = (item: PaletteItem) => {
          const title = item.title.toLowerCase();
          const pageBias = item.kind === 'page' ? 0 : 1;
          if (title === q) return pageBias;
          if (title.startsWith(q)) return 2 + pageBias;
          if (title.includes(q)) return 4 + pageBias;
          return 6 + pageBias;
        };
        return rank(a) - rank(b);
      });
  }, [allItems, query]);

  const safeActive = results.length === 0 ? 0 : Math.min(active, results.length - 1);

  useEffect(() => {
    setActive(0);
  }, [query]);

  useEffect(() => {
    rowRefs.current.length = results.length;
    const el = rowRefs.current[safeActive];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [safeActive, results.length]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((index) =>
        results.length === 0 ? 0 : Math.min(results.length - 1, Math.min(index, results.length - 1) + 1),
      );
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((index) =>
        results.length === 0 ? 0 : Math.max(0, Math.min(index, results.length - 1) - 1),
      );
    } else if (event.key === 'Home') {
      if (results.length > 0) {
        event.preventDefault();
        setActive(0);
      }
    } else if (event.key === 'End') {
      if (results.length > 0) {
        event.preventDefault();
        setActive(results.length - 1);
      }
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const result = results[safeActive];
      if (result) result.onSelect();
    }
  };

  const activeItem = results[safeActive];

  return (
    <div
      className={`fixed inset-0 z-50 flex items-start justify-center bg-black/25 p-4 pt-4 backdrop-blur-[2px] transition-opacity duration-150 ease-out sm:pt-[12vh] ${
        entered ? 'opacity-100' : 'opacity-0'
      }`}
      onMouseDown={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className={`raised-card w-full max-w-[520px] overflow-hidden transition-[opacity,transform] duration-150 ease-[cubic-bezier(0.2,0,0,1)] ${
          entered ? 'translate-y-0 scale-100 opacity-100' : '-translate-y-1 scale-[0.97] opacity-0'
        }`}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-line px-3 py-2.5">
          <Search size={14} className="shrink-0 text-ink-muted" aria-hidden="true" />
          <input
            ref={inputRef}
            role="combobox"
            aria-expanded="true"
            aria-controls={listboxId}
            aria-autocomplete="list"
            aria-activedescendant={activeItem ? optionId(activeItem.id) : undefined}
            aria-label="Search pages, metrics, actions"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Search pages, metrics, actions…"
            className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-faint"
          />
          {query.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setActive(0);
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-control text-ink-muted transition-colors hover:bg-inset hover:text-ink"
            >
              <X size={12} />
            </button>
          )}
          <kbd className="shrink-0 rounded bg-inset px-1.5 py-0.5 text-[10px] font-medium text-ink-muted">
            Esc
          </kbd>
        </div>

        <div
          id={listboxId}
          role="listbox"
          aria-label="Search results"
          className="max-h-[min(360px,60dvh)] overflow-y-auto overscroll-contain py-1"
        >
          {results.length === 0 ? (
            <div role="status" className="px-3 py-6 text-center text-xs text-ink-muted">
              No matches
            </div>
          ) : (
            results.map((item, index) => {
              const isSelected = index === safeActive;
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    rowRefs.current[index] = el;
                  }}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  id={optionId(item.id)}
                  aria-selected={isSelected}
                  onClick={() => item.onSelect()}
                  onMouseEnter={() => setActive(index)}
                  className={`focus-inset relative flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm transition-colors ${
                    isSelected
                      ? 'bg-selection text-ink'
                      : 'text-ink-muted hover:bg-inset hover:text-ink'
                  }`}
                >
                  {isSelected && (
                    <span
                      className="absolute bottom-1.5 left-0.5 top-1.5 w-[2px] rounded-full bg-accent"
                      aria-hidden="true"
                    />
                  )}
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    <Icon
                      size={13}
                      strokeWidth={isSelected ? 2 : 1.75}
                      className={`shrink-0 ${isSelected ? 'text-ink' : 'text-ink-muted'}`}
                      aria-hidden="true"
                    />
                    <span className="shrink-0 text-[11px] font-medium text-ink">{item.title}</span>
                    <span className="min-w-0 flex-1 truncate text-[11px] text-ink-faint">
                      {item.description}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    {item.badge && (
                      <span className="tnum rounded bg-inset px-1.5 py-0.5 text-[10px] font-medium text-ink-muted">
                        {item.badge}
                      </span>
                    )}
                    <ArrowRight size={12} className="shrink-0 text-ink-faint" aria-hidden="true" />
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
