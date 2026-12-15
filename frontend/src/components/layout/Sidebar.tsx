import {
  Activity,
  BatteryMedium,
  Bell,
  Cpu,
  HardDrive,
  LineChart,
  ListTree,
  MemoryStick,
  Monitor,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Power,
  Rocket,
  Server,
  Settings,
  Thermometer,
  type LucideIcon,
} from 'lucide-react';
import { itemsForGroup, NAV_GROUPS, type PageId } from '../../lib/navigation';
import { usePreferences } from '../../lib/store/preferences';
import { navigate, useRoute } from '../../lib/router';
import { Tooltip } from '../ui/Tooltip';
import { IconButton } from '../ui/Button';

export const PAGE_ICONS: Record<PageId, LucideIcon> = {
  overview: Activity,
  processor: Cpu,
  graphics: Monitor,
  memory: MemoryStick,
  storage: HardDrive,
  network: Network,
  thermals: Thermometer,
  battery: BatteryMedium,
  processes: ListTree,
  services: Server,
  startup: Rocket,
  analytics: LineChart,
  alerts: Bell,
  remote: Power,
  settings: Settings,
};

export const FOCUSABLE_SELECTOR =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

export function trapDialogTab(container: HTMLElement | null, event: KeyboardEvent): void {
  if (event.key !== 'Tab' || !container) return;
  const focusables = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  if (focusables.length === 0) {
    event.preventDefault();
    return;
  }
  const first = focusables[0]!;
  const last = focusables[focusables.length - 1]!;
  const current = document.activeElement;
  if (event.shiftKey) {
    if (current === first || !container.contains(current)) {
      event.preventDefault();
      last.focus();
    }
  } else if (current === last || !container.contains(current)) {
    event.preventDefault();
    first.focus();
  }
}

export function SidebarBrandMark() {
  return (
    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] border border-black/10 bg-[#1D1D1F] shadow-panel dark:border-line-strong dark:bg-surface">
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" aria-hidden="true">
        <path
          d="M12 3.25L5.5 6v5.25c0 4.35 2.7 8.3 6.5 9.75 3.8-1.45 6.5-5.4 6.5-9.75V6L12 3.25Z"
          stroke="#F5F5F7"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
        <path
          d="M9 12.25l1.95 1.95 4.05-4.1"
          stroke="var(--accent)"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

export function Sidebar() {
  const collapsed = usePreferences((state) => state.sidebarCollapsed);
  const toggle = usePreferences((state) => state.toggleSidebar);
  const route = useRoute();

  return (
    <aside
      className="hidden h-full w-full min-w-0 flex-col border-r border-line bg-canvas lg:flex"
      aria-label="Primary navigation"
    >
      <div
        className={`flex h-[var(--toolbar-height)] shrink-0 items-center border-b border-line px-3 ${
          collapsed ? 'justify-center' : 'gap-2.5'
        }`}
      >
        <SidebarBrandMark />
        {!collapsed && (
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold leading-tight text-ink">ZOR Sentinel</p>
            <p className="truncate text-[10px] leading-tight text-ink-muted">Hardware monitor</p>
          </div>
        )}
      </div>

      <nav className="flex-1 overflow-y-auto px-2 py-2">
        {NAV_GROUPS.map((group, groupIndex) => {
          const items = itemsForGroup(group);
          return (
            <div key={group} className={collapsed ? 'mb-1.5' : 'mb-3'}>
              {collapsed ? (
                groupIndex > 0 && <div className="mx-2 my-1.5 h-px bg-line" aria-hidden="true" />
              ) : (
                <p className="px-2 pb-1 pt-2 text-[10px] font-medium uppercase tracking-wide text-ink-faint">
                  {group}
                </p>
              )}
              <ul className="space-y-0.5">
                {items.map((item) => {
                  const active = route.path === item.path;
                  const Icon = PAGE_ICONS[item.id];
                  const button = (
                    <button
                      type="button"
                      onClick={() => navigate(item.path)}
                      aria-current={active ? 'page' : undefined}
                      aria-label={collapsed ? item.label : undefined}
                      className={`focus-inset group relative flex h-7 w-full items-center rounded-control px-2 text-left text-[12px] font-medium transition-colors ${
                        active
                          ? 'bg-selection text-ink'
                          : 'text-ink-muted hover:bg-inset hover:text-ink'
                      } ${collapsed ? 'justify-center' : 'gap-2'}`}
                    >
                      {active && (
                        <span
                          className="absolute bottom-1.5 left-0.5 top-1.5 w-[2.5px] rounded-full bg-accent"
                          aria-hidden="true"
                        />
                      )}
                      <Icon
                        size={14}
                        strokeWidth={active ? 2 : 1.75}
                        className={`shrink-0 transition-colors ${
                          active ? 'text-ink' : 'text-ink-muted group-hover:text-ink'
                        }`}
                      />
                      {!collapsed && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
                    </button>
                  );
                  return (
                    <li key={item.id}>
                      {collapsed ? (
                        <Tooltip content={item.label} placement="right">
                          {button}
                        </Tooltip>
                      ) : (
                        button
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      <div
        className={`flex shrink-0 items-center border-t border-line px-2 py-2 ${
          collapsed ? 'justify-center' : 'justify-start'
        }`}
      >
        <IconButton
          type="button"
          onClick={toggle}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!collapsed}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
        </IconButton>
      </div>
    </aside>
  );
}
