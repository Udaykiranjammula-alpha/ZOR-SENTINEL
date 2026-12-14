import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type Appearance = 'system' | 'light' | 'dark';
export type RangeKey = '5m' | '15m' | '1h' | '6h' | '24h';

/**
 * Resolve default backend origin automatically:
 * - Unified production origin (`http://127.0.0.1:8765` or `https://<pc>.<tailnet>.ts.net`) uses same-origin.
 * - Vite dev/preview ports (`5173`, `4173`) and Tauri shell target `http://127.0.0.1:8765`.
 */
export function defaultBaseUrl(): string {
  if (typeof window === 'undefined' || !window.location) return 'http://127.0.0.1:8765';
  const { protocol, hostname, port, origin } = window.location;
  if (
    (protocol === 'http:' || protocol === 'https:') &&
    hostname !== 'tauri.localhost' &&
    port !== '5173' &&
    port !== '4173'
  ) {
    return origin;
  }
  return 'http://127.0.0.1:8765';
}

export const RANGES: Array<{ key: RangeKey; label: string; seconds: number; intervalSeconds: number }> = [
  { key: '5m', label: '5 min', seconds: 300, intervalSeconds: 1 },
  { key: '15m', label: '15 min', seconds: 900, intervalSeconds: 2 },
  { key: '1h', label: '1 hour', seconds: 3600, intervalSeconds: 5 },
  { key: '6h', label: '6 hours', seconds: 21600, intervalSeconds: 30 },
  { key: '24h', label: '24 hours', seconds: 86400, intervalSeconds: 120 },
];

interface PreferencesState {
  appearance: Appearance;
  sidebarCollapsed: boolean;
  reduceMotion: boolean;
  baseUrl: string;
  token: string;
  websocketPath: string;
  staleAfterSeconds: number;
  processRefreshSeconds: number;
  range: RangeKey;
  showLocalRules: boolean;
  setAppearance: (value: Appearance) => void;
  setSidebarCollapsed: (value: boolean) => void;
  toggleSidebar: () => void;
  setReduceMotion: (value: boolean) => void;
  setConnection: (value: { baseUrl?: string; token?: string; websocketPath?: string }) => void;
  setStaleAfterSeconds: (value: number) => void;
  setProcessRefreshSeconds: (value: number) => void;
  setRange: (value: RangeKey) => void;
  setShowLocalRules: (value: boolean) => void;
}

export const usePreferences = create<PreferencesState>()(
  persist(
    (set) => ({
      appearance: 'system',
      sidebarCollapsed: false,
      reduceMotion: false,
      baseUrl: defaultBaseUrl(),
      token: '',
      websocketPath: '/ws/v1/telemetry',
      staleAfterSeconds: 6,
      processRefreshSeconds: 5,
      range: '15m',
      showLocalRules: true,
      setAppearance: (appearance) => set({ appearance }),
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
      setReduceMotion: (reduceMotion) => set({ reduceMotion }),
      setConnection: (value) =>
        set((state) => ({
          baseUrl: value.baseUrl ?? state.baseUrl,
          token: value.token ?? state.token,
          websocketPath: value.websocketPath ?? state.websocketPath,
        })),
      setStaleAfterSeconds: (staleAfterSeconds) =>
        set({ staleAfterSeconds: Math.min(120, Math.max(3, staleAfterSeconds)) }),
      setProcessRefreshSeconds: (processRefreshSeconds) =>
        set({ processRefreshSeconds: Math.min(60, Math.max(2, processRefreshSeconds)) }),
      setRange: (range) => set({ range }),
      setShowLocalRules: (showLocalRules) => set({ showLocalRules }),
    }),
    {
      name: 'zor.ui.v1',
      partialize: (state) => ({
        appearance: state.appearance,
        sidebarCollapsed: state.sidebarCollapsed,
        reduceMotion: state.reduceMotion,
        baseUrl: state.baseUrl,
        token: state.token,
        websocketPath: state.websocketPath,
        staleAfterSeconds: state.staleAfterSeconds,
        processRefreshSeconds: state.processRefreshSeconds,
        range: state.range,
        showLocalRules: state.showLocalRules,
      }),
      onRehydrateStorage: () => (state) => {
        if (!state || typeof window === 'undefined' || !window.location) return;
        const { hostname, protocol } = window.location;
        const isRemoteOrigin =
          (protocol === 'http:' || protocol === 'https:') &&
          hostname !== '127.0.0.1' &&
          hostname !== 'localhost' &&
          hostname !== 'tauri.localhost';
        // Never allow a remote mobile browser to point at the phone's own localhost
        if (isRemoteOrigin && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(state.baseUrl)) {
          state.setConnection({ baseUrl: defaultBaseUrl() });
        }
      },
    },
  ),
);
