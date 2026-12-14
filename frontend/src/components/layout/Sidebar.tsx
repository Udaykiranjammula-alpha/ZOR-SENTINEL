import { useEffect, useState, type ComponentType } from 'react';
import { NAV_GROUPS, NAV_ITEMS, type PageId } from '../../lib/navigation';
import { usePreferences } from '../../lib/store/preferences';
import { navigate } from '../../lib/router';
import { useRoute } from '../../lib/router';
import { Tooltip } from '../ui/Tooltip';
import { IconButton } from '../ui/Button';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';

const ICONS: Record<PageId, string> = {
  overview: 'Activity', processor: 'Cpu', graphics: 'Monitor', memory: 'MemoryStick',
  storage: 'HardDrive', network: 'Network', thermals: 'Thermometer', battery: 'BatteryMedium',
  processes: 'ListTree', services: 'Server', startup: 'Rocket', analytics: 'LineChart',
  alerts: 'Bell', remote: 'Power', settings: 'Settings',
};

import * as Lucide from 'lucide-react';

export function Sidebar() {
  const collapsed = usePreferences((state) => state.sidebarCollapsed);
  const toggle = usePreferences((state) => state.toggleSidebar);
  const route = useRoute();
  const isMobile = useIsMobile();

  if (isMobile) return null;

  return (
    <aside
      className={`flex h-full flex-col border-r border-line bg-canvas transition-[width] duration-150 ${
        collapsed ? 'w-[60px]' : 'w-[216px]'
      }`}
      aria-label="Primary navigation"
    >
      <div className={`flex items-center border-b border-line px-3 py-3 ${collapsed ? 'justify-center' : 'gap-2'}`}>
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control bg-ink text-canvas">
          <Lucide.ShieldCheck size={15} strokeWidth={2} />
        </div>
        {!collapsed && (
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-ink">ZOR Sentinel</p>
            <p className="truncate text-[10px] text-ink-muted">Hardware monitor</p>
          </div>
        )}
      </div>

      <nav className="flex-1 overflow-y-auto px-2 py-2">
        {NAV_GROUPS.map((group) => {
          const items = NAV_ITEMS.filter((item) => item.group === group);
          return (
            <div key={group} className="mb-3">
              {!collapsed && (
                <p className="px-2 pb-1 pt-2 text-[10px] font-medium uppercase tracking-wide text-ink-faint">{group}</p>
              )}
              <ul className="space-y-0.5">
                {items.map((item) => {
                  const active = route.path === item.path;
                  const Icon = (Lucide as unknown as Record<string, ComponentType<{ size?: number; strokeWidth?: number }>>)[ICONS[item.id]] ?? Lucide.Circle;
                  const button = (
                    <button
                      type="button"
                      onClick={() => navigate(item.path)}
                      aria-current={active ? 'page' : undefined}
                      className={`flex h-7 w-full items-center rounded-control px-2 text-left text-[12px] font-medium transition-colors ${
                        active
                          ? 'bg-selection text-ink'
                          : 'text-ink-muted hover:bg-inset hover:text-ink'
                      } ${collapsed ? 'justify-center' : 'gap-2'}`}
                    >
                      <Icon size={14} strokeWidth={1.8} />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </button>
                  );
                  return (
                    <li key={item.id}>
                      {collapsed ? <Tooltip content={item.label}>{button}</Tooltip> : button}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      <div className="border-t border-line px-2 py-2">
        <IconButton onClick={toggle} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
          {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
        </IconButton>
      </div>
    </aside>
  );
}

function useIsMobile() {
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const list = window.matchMedia('(max-width: 1023px)');
    const onChange = () => setMobile(list.matches);
    onChange();
    list.addEventListener('change', onChange);
    return () => list.removeEventListener('change', onChange);
  }, []);
  return mobile;
}
