import { useEffect, useRef, useState } from 'react';
import { Menu, X } from 'lucide-react';
import { itemForPage, itemsForGroup, MOBILE_PRIMARY, NAV_GROUPS } from '../../lib/navigation';
import { navigate, useRoute } from '../../lib/router';
import { usePreferences } from '../../lib/store/preferences';
import { PAGE_ICONS, SidebarBrandMark, trapDialogTab } from './Sidebar';

export function MobileNav({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const route = useRoute();
  const reduceMotion = usePreferences((state) => state.reduceMotion);
  const [entered, setEntered] = useState(false);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const lastPathRef = useRef(route.path);

  useEffect(() => {
    if (lastPathRef.current !== route.path) {
      lastPathRef.current = route.path;
      onOpenChange(false);
    }
  }, [route.path, onOpenChange]);

  useEffect(() => {
    if (!open) {
      setEntered(false);
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        const previous = previousFocusRef.current;
        previousFocusRef.current = null;
        if (previous && previous.isConnected) {
          requestAnimationFrame(() => previous.focus());
        }
      }
      return;
    }

    wasOpenRef.current = true;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (reduceMotion) {
      setEntered(true);
    } else {
      const raf = requestAnimationFrame(() => setEntered(true));
      return () => cancelAnimationFrame(raf);
    }
  }, [open, reduceMotion]);

  useEffect(() => {
    if (!open) return;

    closeBtnRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onOpenChange(false);
        return;
      }

      if (event.key === 'Tab') {
        trapDialogTab(drawerRef.current, event);
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onOpenChange]);

  const visible = open && (entered || reduceMotion);
  const moreActive = open || !MOBILE_PRIMARY.includes(route.page);

  return (
    <>
      <nav
        className="fixed inset-x-0 bottom-0 z-40 flex min-h-14 items-center justify-around border-t border-line bg-canvas/95 px-2 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
        aria-label="Mobile navigation"
      >
        {MOBILE_PRIMARY.map((id) => {
          const item = itemForPage(id);
          const Icon = PAGE_ICONS[id];
          const active = route.path === item.path;
          return (
            <button
              key={id}
              type="button"
              onClick={() => navigate(item.path)}
              aria-current={active ? 'page' : undefined}
              className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 py-1.5 text-[10px] font-medium transition-colors ${
                active ? 'text-ink' : 'text-ink-muted hover:text-ink'
              }`}
            >
              <span
                className={`flex h-6 w-10 items-center justify-center rounded-full transition-colors ${
                  active ? 'bg-selection' : ''
                }`}
              >
                <Icon size={17} strokeWidth={active ? 2 : 1.75} />
              </span>
              <span className="max-w-full truncate">{item.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => onOpenChange(true)}
          aria-label="Open full menu"
          aria-expanded={open}
          aria-controls="mobile-nav-drawer"
          className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 py-1.5 text-[10px] font-medium transition-colors ${
            moreActive ? 'text-ink' : 'text-ink-muted hover:text-ink'
          }`}
        >
          <span
            className={`flex h-6 w-10 items-center justify-center rounded-full transition-colors ${
              moreActive ? 'bg-selection' : ''
            }`}
          >
            <Menu size={17} strokeWidth={moreActive ? 2 : 1.75} />
          </span>
          <span className="max-w-full truncate">More</span>
        </button>
      </nav>

      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className={`absolute inset-0 bg-black/30 backdrop-blur-[1px] transition-opacity duration-150 ease-out ${
              visible ? 'opacity-100' : 'opacity-0'
            }`}
            onClick={() => onOpenChange(false)}
            aria-hidden="true"
          />
          <div
            id="mobile-nav-drawer"
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className={`absolute inset-y-0 left-0 flex w-[264px] max-w-[85vw] origin-left flex-col border-r border-line bg-canvas shadow-pop transition-[opacity,transform] duration-150 ease-[cubic-bezier(0.2,0,0,1)] ${
              visible ? 'translate-x-0 scale-100 opacity-100' : '-translate-x-3 scale-[0.98] opacity-0'
            }`}
          >
            <div className="flex h-[var(--toolbar-height)] shrink-0 items-center justify-between border-b border-line px-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <SidebarBrandMark />
                <span className="truncate text-[13px] font-semibold text-ink">ZOR Sentinel</span>
              </div>
              <button
                ref={closeBtnRef}
                type="button"
                onClick={() => onOpenChange(false)}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-ink-muted transition-colors hover:bg-inset hover:text-ink"
                aria-label="Close menu"
              >
                <X size={16} />
              </button>
            </div>
            <nav
              className="flex-1 overflow-y-auto overscroll-contain px-2 py-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]"
              aria-label="All pages"
            >
              {NAV_GROUPS.map((group) => {
                const items = itemsForGroup(group);
                return (
                  <div key={group} className="mb-3">
                    <p className="px-3 pb-1 pt-2 text-[10px] font-medium uppercase tracking-wide text-ink-faint">
                      {group}
                    </p>
                    <ul className="space-y-0.5">
                      {items.map((item) => {
                        const Icon = PAGE_ICONS[item.id];
                        const active = route.path === item.path;
                        return (
                          <li key={item.id}>
                            <button
                              type="button"
                              onClick={() => {
                                navigate(item.path);
                                onOpenChange(false);
                              }}
                              aria-current={active ? 'page' : undefined}
                              className={`focus-inset relative flex h-9 w-full items-center gap-3 rounded-control px-3 text-left text-sm font-medium transition-colors ${
                                active
                                  ? 'bg-selection text-ink'
                                  : 'text-ink-muted hover:bg-inset hover:text-ink'
                              }`}
                            >
                              {active && (
                                <span
                                  className="absolute bottom-2 left-1 top-2 w-[2.5px] rounded-full bg-accent"
                                  aria-hidden="true"
                                />
                              )}
                              <Icon size={16} strokeWidth={active ? 2 : 1.75} className="shrink-0" />
                              <span className="min-w-0 flex-1 truncate">{item.label}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </nav>
          </div>
        </div>
      )}
    </>
  );
}
