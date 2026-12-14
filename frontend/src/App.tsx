import { useEffect } from 'react';
import { TelemetryProvider } from './components/providers/TelemetryProvider';
import { AppShell } from './components/layout/AppShell';
import { usePreferences } from './lib/store/preferences';

export default function App() {
  const appearance = usePreferences((state) => state.appearance);
  useEffect(() => {
    const apply = () => {
      const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      const dark = appearance === 'dark' || (appearance === 'system' && systemDark);
      document.documentElement.classList.toggle('dark', dark);
    };
    apply();
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [appearance]);

  return (
    <TelemetryProvider>
      <AppShell />
    </TelemetryProvider>
  );
}
