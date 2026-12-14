import { useEffect, type ComponentType } from 'react';
import { NAV_ITEMS, MOBILE_PRIMARY } from '../../lib/navigation';
import { navigate } from '../../lib/router';
import { useRoute } from '../../lib/router';
import { X } from 'lucide-react';
import * as Lucide from 'lucide-react';

const ICONS: Record<string, string> = {
  overview: 'Activity', processor: 'Cpu', graphics: 'Monitor', memory: 'MemoryStick',
  storage: 'HardDrive', network: 'Network', thermals: 'Thermometer', battery: 'BatteryMedium',
  processes: 'ListTree', services: 'Server', startup: 'Rocket', analytics: 'LineChart',
  alerts: 'Bell', remote: 'Power', settings: 'Settings',
};

export function MobileNav({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const route = useRoute();

  useEffect(() => {
    onOpenChange(false);
  }, [route.path, onOpenChange]);

  return (
    <>
      <nav className="fixed inset-x-0 bottom-0 z-40 flex h-14 items-center justify-around border-t border-line bg-canvas/95 px-2 backdrop-blur lg:hidden" aria-label="Mobile navigation">
        {MOBILE_PRIMARY.map((id) => {
          const item = NAV_ITEMS.find((entry) => entry.id === id)!;
          const Icon = (Lucide as unknown as Record<string, ComponentType<{ size?: number; strokeWidth?: number }>>)[ICONS[id]] ?? Lucide.Circle;
          const active = route.path === item.path;
          return (
            <button
              key={id}
              type="button"
              onClick={() => navigate(item.path)}
              className={`flex flex-1 flex-col items-center gap-0.5 py-1 text-[10px] font-medium ${
                active ? 'text-ink' : 'text-ink-muted'
              }`}
            >
              <Icon size={18} strokeWidth={active ? 2 : 1.7} />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => onOpenChange(true)}
          className="flex flex-1 flex-col items-center gap-0.5 py-1 text-[10px] font-medium text-ink-muted"
          aria-label="Open full menu"
        >
          <Lucide.Menu size={18} />
          <span>More</span>
        </button>
      </nav>

      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/30" onClick={() => onOpenChange(false)} />
          <div className="absolute inset-y-0 left-0 w-[260px] overflow-y-auto bg-canvas shadow-pop">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <span className="text-sm font-semibold text-ink">ZOR Sentinel</span>
              <button type="button" onClick={() => onOpenChange(false)} className="text-ink-muted" aria-label="Close menu">
                <X size={16} />
              </button>
            </div>
            <nav className="px-2 py-2">
              {NAV_ITEMS.map((item) => {
                const Icon = (Lucide as unknown as Record<string, ComponentType<{ size?: number; strokeWidth?: number }>>)[ICONS[item.id]] ?? Lucide.Circle;
                const active = route.path === item.path;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.path)}
                    className={`flex h-9 w-full items-center gap-3 rounded-control px-3 text-left text-sm font-medium ${
                      active ? 'bg-selection text-ink' : 'text-ink-muted hover:bg-inset hover:text-ink'
                    }`}
                  >
                    <Icon size={16} strokeWidth={1.8} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      )}
    </>
  );
}
