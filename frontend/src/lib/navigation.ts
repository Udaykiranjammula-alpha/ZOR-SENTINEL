/**
 * Navigation map. One source for the sidebar, the command palette, keyboard
 * shortcuts and the mobile drawer.
 */

export type PageId =
  | 'overview'
  | 'processor'
  | 'graphics'
  | 'memory'
  | 'storage'
  | 'network'
  | 'thermals'
  | 'battery'
  | 'processes'
  | 'services'
  | 'startup'
  | 'analytics'
  | 'alerts'
  | 'remote'
  | 'settings';

export interface NavItem {
  id: PageId;
  path: string;
  label: string;
  group: NavGroup;
  description: string;
  shortcut: string | null;
}

export type NavGroup = 'Overview' | 'Hardware' | 'Activity' | 'Operations';

export const NAV_ITEMS: NavItem[] = [
  { id: 'overview', path: '/', label: 'Overview', group: 'Overview', description: 'System health at a glance', shortcut: '1' },
  { id: 'processor', path: '/processor', label: 'Processor', group: 'Hardware', description: 'CPU load, cores and frequency', shortcut: '2' },
  { id: 'graphics', path: '/graphics', label: 'Graphics', group: 'Hardware', description: 'GPU utilization, VRAM and clocks', shortcut: '3' },
  { id: 'memory', path: '/memory', label: 'Memory', group: 'Hardware', description: 'RAM, cache, modules and swap', shortcut: '4' },
  { id: 'storage', path: '/storage', label: 'Storage', group: 'Hardware', description: 'Disks, volumes, throughput and health', shortcut: '5' },
  { id: 'network', path: '/network', label: 'Network', group: 'Hardware', description: 'Interfaces, traffic, latency and connections', shortcut: '6' },
  { id: 'thermals', path: '/thermals', label: 'Thermals', group: 'Hardware', description: 'Temperatures, sensors and fan speeds', shortcut: '7' },
  { id: 'battery', path: '/battery', label: 'Battery', group: 'Hardware', description: 'Charge, health and power draw', shortcut: '8' },
  { id: 'processes', path: '/processes', label: 'Processes', group: 'Activity', description: 'Running processes and resource usage', shortcut: '9' },
  { id: 'services', path: '/services', label: 'Services', group: 'Activity', description: 'Windows services, status and start type', shortcut: null },
  { id: 'startup', path: '/startup', label: 'Startup', group: 'Activity', description: 'Startup apps and scheduled boot tasks', shortcut: null },
  { id: 'analytics', path: '/analytics', label: 'Analytics', group: 'Activity', description: 'Historical trends and CSV export', shortcut: null },
  { id: 'alerts', path: '/alerts', label: 'Alerts', group: 'Operations', description: 'Active alerts, rules and thresholds', shortcut: null },
  { id: 'remote', path: '/remote', label: 'Remote', group: 'Operations', description: 'Power actions, capabilities and audit log', shortcut: null },
  { id: 'settings', path: '/settings', label: 'Settings', group: 'Operations', description: 'Connection, auth, theme and agent settings', shortcut: ',' },
];

export const NAV_GROUPS: NavGroup[] = ['Overview', 'Hardware', 'Activity', 'Operations'];

export function itemForPage(id: PageId): NavItem {
  return NAV_ITEMS.find((item) => item.id === id) ?? NAV_ITEMS[0]!;
}

/** Resolve a route path (stripping optional query strings or trailing slashes) to its navigation entry. */
export function itemForPath(path: string): NavItem {
  const [rawPath = '/'] = path.split('?');
  const clean = rawPath.endsWith('/') && rawPath !== '/' ? rawPath.slice(0, -1) : rawPath || '/';
  return NAV_ITEMS.find((item) => item.path === clean) ?? NAV_ITEMS[0]!;
}

/** Return navigation items belonging to a given sidebar/drawer section group. */
export function itemsForGroup(group: NavGroup): NavItem[] {
  return NAV_ITEMS.filter((item) => item.group === group);
}

/** Filter and rank navigation items for command-palette matching against label, description, or group. */
export function searchNavItems(query: string): NavItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return NAV_ITEMS;
  const rank = (item: NavItem) => {
    const label = item.label.toLowerCase();
    if (label === q) return 0;
    if (label.startsWith(q)) return 1;
    if (label.includes(q)) return 2;
    return 3;
  };
  return NAV_ITEMS.filter(
    (item) =>
      item.label.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q) ||
      item.group.toLowerCase().includes(q),
  ).sort((a, b) => rank(a) - rank(b));
}

export const MOBILE_PRIMARY: PageId[] = ['overview', 'processor', 'memory', 'processes', 'alerts'];
