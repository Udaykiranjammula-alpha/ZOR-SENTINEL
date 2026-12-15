import { Component, Suspense, useEffect, type ReactNode } from 'react';
import { QueryErrorResetBoundary } from '@tanstack/react-query';
import { TelemetryProvider } from './components/providers/TelemetryProvider';
import { AppShell } from './components/layout/AppShell';
import { usePreferences } from './lib/store/preferences';

interface ErrorBoundaryProps {
  children: ReactNode;
  onReset: () => void;
}

interface ErrorBoundaryState {
  error: Error | null;
}

class AppErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  private handleReset = () => {
    this.setState({ error: null });
    this.props.onReset();
  };

  override render() {
    if (!this.state.error) return this.props.children;

    return (
      <div className="flex h-full min-h-screen items-center justify-center bg-canvas p-6">
        <div role="alert" className="surface-card w-full max-w-[420px] space-y-3 p-5">
          <div className="space-y-1">
            <h1 className="text-sm font-semibold text-ink">Unable to render view</h1>
            <p className="text-xs text-ink-muted">
              {this.state.error.message || 'An unexpected interface error occurred.'}
            </p>
          </div>
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleReset}
              className="inline-flex h-7 items-center rounded-control bg-ink px-3 text-xs font-medium text-canvas transition-opacity hover:opacity-90"
            >
              Try again
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex h-7 items-center rounded-control border border-line bg-surface px-3 text-xs font-medium text-ink transition-colors hover:bg-raised"
            >
              Reload page
            </button>
          </div>
        </div>
      </div>
    );
  }
}

function ShellFallback() {
  return (
    <div className="flex h-full items-center justify-center bg-canvas p-6" role="status" aria-label="Loading interface">
      <div className="w-full max-w-[360px] space-y-2.5">
        <div className="skeleton h-4 w-36 rounded-control" />
        <div className="skeleton h-20 w-full rounded-panel" />
      </div>
    </div>
  );
}

export default function App() {
  const appearance = usePreferences((state) => state.appearance);

  useEffect(() => {
    const root = document.documentElement;
    if (appearance !== 'system') {
      root.classList.toggle('dark', appearance === 'dark');
      return;
    }
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      root.classList.toggle('dark', media.matches);
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [appearance]);

  return (
    <QueryErrorResetBoundary>
      {({ reset }) => (
        <AppErrorBoundary onReset={reset}>
          <TelemetryProvider>
            <Suspense fallback={<ShellFallback />}>
              <AppShell />
            </Suspense>
          </TelemetryProvider>
        </AppErrorBoundary>
      )}
    </QueryErrorResetBoundary>
  );
}
