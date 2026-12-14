import { useEffect, useMemo, useRef, useState } from 'react';
import { NAV_ITEMS } from '../../lib/navigation';
import { navigate } from '../../lib/router';
import { Search, ArrowRight } from 'lucide-react';

interface CommandPaletteProps { onClose: () => void; }

export function CommandPalette({ onClose }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return NAV_ITEMS;
    return NAV_ITEMS.filter(
      (item) => item.label.toLowerCase().includes(q) || item.description.toLowerCase().includes(q),
    ).sort((a, b) => {
      const rank = (item: (typeof NAV_ITEMS)[number]) => {
        const label = item.label.toLowerCase();
        if (label === q) return 0;
        if (label.startsWith(q)) return 1;
        if (label.includes(q)) return 2;
        return 3;
      };
      return rank(a) - rank(b);
    });
  }, [query]);

  useEffect(() => {
    setActive(0);
  }, [results]);

  const select = (path: string) => {
    navigate(path);
    onClose();
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((index) => Math.min(results.length - 1, index + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((index) => Math.max(0, index - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const result = results[active];
      if (result) select(result.path);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/25 p-4 pt-[12vh] backdrop-blur-[2px]" onMouseDown={onClose}>
      <div className="raised-card w-full max-w-[520px] overflow-hidden" onMouseDown={(event) => event.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-line px-3 py-2.5">
          <Search size={14} className="text-ink-muted" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Search pages, metrics, actions…"
            className="flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-faint"
          />
          <kbd className="rounded bg-inset px-1 py-0.5 text-[10px] text-ink-muted">Esc</kbd>
        </div>
        <ul className="max-h-[360px] overflow-y-auto py-1">
          {results.length === 0 && <li className="px-3 py-6 text-center text-xs text-ink-muted">No matches</li>}
          {results.map((item, index) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => select(item.path)}
                onMouseEnter={() => setActive(index)}
                className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm transition-colors ${
                  index === active ? 'bg-selection text-ink' : 'text-ink-muted hover:bg-inset hover:text-ink'
                }`}
              >
                <span className="flex items-center gap-2">
                  <span className="text-[11px] font-medium text-ink">{item.label}</span>
                  <span className="text-[11px] text-ink-faint">{item.description}</span>
                </span>
                <ArrowRight size={12} className="text-ink-faint" />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
