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
  { id: 'graphics', path: '/graphics', label: 'Graphics', group: 'Hardware', description: 'GPU utilization, memory and clocks', shortcut: '3' },
  { id: 'memory', path: '/memory', label: 'Memory', group: 'Hardware', description: 'RAM, cache and swap', shortcut: '4' },
  { id: 'storage', path: '/storage', label: 'Storage', group: 'Hardware', description: 'Volumes, throughput and health', shortcut: '5' },
  { id: 'network', path: '/network', label: 'Network', group: 'Hardware', description: 'Links, traffic and latency', shortcut: '6' },
  { id: 'thermals', path: '/thermals', label: 'Thermals', group: 'Hardware', description: 'Temperatures and fans', shortcut: '7' },
  { id: 'battery', path: '/battery', label: 'Battery', group: 'Hardware', description: 'Charge, health and power draw', shortcut: '8' },
  { id: 'processes', path: '/processes', label: 'Processes', group: 'Activity', description: 'Running processes and resource use', shortcut: '9' },
  { id: 'services', path: '/services', label: 'Services', group: 'Activity', description: 'Background services', shortcut: null },
  { id: 'startup', path: '/startup', label: 'Startup', group: 'Activity', description: 'Items that start with the system', shortcut: null },
  { id: 'analytics', path: '/analytics', label: 'Analytics', group: 'Activity', description: 'Historical trends', shortcut: null },
  { id: 'alerts', path: '/alerts', label: 'Alerts', group: 'Operations', description: 'Thresholds and events', shortcut: null },
  { id: 'remote', path: '/remote', label: 'Remote', group: 'Operations', description: 'Power and session actions', shortcut: null },
  { id: 'settings', path: '/settings', label: 'Settings', group: 'Operations', description: 'Connection and appearance', shortcut: ',' },
];

export const NAV_GROUPS: NavGroup[] = ['Overview', 'Hardware', 'Activity', 'Operations'];

export function itemForPage(id: PageId): NavItem {
  return NAV_ITEMS.find((item) => item.id === id) ?? NAV_ITEMS[0]!;
}

export const MOBILE_PRIMARY: PageId[] = ['overview', 'processor', 'memory', 'processes', 'alerts'];
