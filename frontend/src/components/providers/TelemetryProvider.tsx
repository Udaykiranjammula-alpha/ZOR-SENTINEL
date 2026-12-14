import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { usePreferences } from '../../lib/store/preferences';
import { useConnection, useTelemetry } from '../../lib/store/telemetry';
import { TelemetrySocket } from '../../lib/realtime/socket';
import { api, ApiError, configureClient } from '../../lib/api/client';
import { evaluateLocalRules } from '../../lib/alerts/localRules';
import { useDocumentVisible } from '../../lib/hooks/useEnvironment';

export function TelemetryProvider({ children }: { children: React.ReactNode }) {
  const baseUrl = usePreferences((state) => state.baseUrl);
  const token = usePreferences((state) => state.token);
  const wsPath = usePreferences((state) => state.websocketPath);
  const staleAfterSeconds = usePreferences((state) => state.staleAfterSeconds);
  const processRefreshSeconds = usePreferences((state) => state.processRefreshSeconds);
  const showLocalRules = usePreferences((state) => state.showLocalRules);
  const reduceMotion = usePreferences((state) => state.reduceMotion);
  const visible = useDocumentVisible();

  const setStatus = useConnection((state) => state.setStatus);
  const setCanQuery = useConnection((state) => state.setCanQuery);
  const noteFrame = useConnection((state) => state.noteFrame);
  const status = useConnection((state) => state.status);
  const applySnapshot = useTelemetry((state) => state.applySnapshot);
  const setProcesses = useTelemetry((state) => state.setProcesses);
  const setSystem = useTelemetry((state) => state.setSystem);
  const pushAlert = useTelemetry((state) => state.pushAlert);

  const showLocalRulesRef = useRef(showLocalRules);
  showLocalRulesRef.current = showLocalRules;

  useEffect(() => {
    document.documentElement.dataset.reduceMotion = reduceMotion ? 'true' : 'false';
  }, [reduceMotion]);

  const socketRef = useRef<TelemetrySocket | null>(null);

  useEffect(() => {
    configureClient({ baseUrl, token: token === '' ? null : token });
  }, [baseUrl, token]);

  // Public auth status check prevents unauthenticated first-visit console 403 noise
  // when no bearer token or session cookie is active yet.
  const authStatusQuery = useQuery({
    queryKey: ['auth-status', baseUrl, token],
    queryFn: ({ signal }) => api.authStatus(signal),
    staleTime: 10000,
    retry: 0,
  });

  const knownUnauthenticated =
    token === '' &&
    ((authStatusQuery.isSuccess && !authStatusQuery.data.authenticated) ||
      (authStatusQuery.error instanceof ApiError && authStatusQuery.error.kind === 'auth'));
  const awaitingAuthGate = token === '' && !authStatusQuery.isFetched && !authStatusQuery.isError;
  const authReady = !knownUnauthenticated && !awaitingAuthGate;
  const canQuery = authReady && status !== 'unauthorized';

  useEffect(() => {
    setCanQuery(canQuery);
  }, [canQuery, setCanQuery]);

  useEffect(() => {
    if (knownUnauthenticated) {
      const initialized = authStatusQuery.data?.initialized ?? false;
      setStatus('unauthorized', initialized ? 'Sign in required' : 'Administrator setup required');
      return;
    }
    if (awaitingAuthGate) {
      return;
    }

    const socket = new TelemetrySocket(
      {
        baseUrl,
        path: wsPath,
        token: token === '' ? null : token,
        staleAfterMs: staleAfterSeconds * 1000,
        paused: !visible,
      },
      {
        onStatus: (next, detail) => setStatus(next, detail),
        onSnapshot: (snapshot) => {
          applySnapshot(snapshot);
          if (showLocalRulesRef.current) {
            for (const alert of evaluateLocalRules(snapshot, useTelemetry.getState().samples)) {
              pushAlert(alert);
            }
          }
        },
        onAlert: (alert) => pushAlert(alert),
        onFrameReceived: () => noteFrame(),
      },
    );
    socketRef.current = socket;
    socket.start();
    return () => {
      socket.dispose();
      socketRef.current = null;
    };
  }, [
    baseUrl,
    token,
    wsPath,
    staleAfterSeconds,
    visible,
    knownUnauthenticated,
    awaitingAuthGate,
    authStatusQuery.data?.initialized,
    setStatus,
    noteFrame,
    applySnapshot,
    pushAlert,
  ]);

  // The contract exposes the process inventory on its own paginated endpoint,
  // not in the snapshot. Refresh it on the user's cadence while visible.
  const processesQuery = useQuery({
    queryKey: ['processes', 'inventory', baseUrl, token],
    queryFn: ({ signal }) => api.processes({ pageSize: 200, sortBy: 'cpu_percent' }, signal),
    enabled: visible && canQuery,
    refetchInterval: visible && canQuery ? processRefreshSeconds * 1000 : false,
    retry: 1,
    staleTime: 2000,
  });

  useEffect(() => {
    if (processesQuery.data) setProcesses(processesQuery.data.items, processesQuery.data.total);
  }, [processesQuery.data, setProcesses]);

  // Slow-changing inventory: uptime, OS build, memory speed and power source.
  const systemQuery = useQuery({
    queryKey: ['system-info', baseUrl, token],
    queryFn: ({ signal }) => api.system(signal),
    enabled: visible && canQuery,
    refetchInterval: visible && canQuery ? 60000 : false,
    retry: 1,
    staleTime: 30000,
  });

  useEffect(() => {
    if (systemQuery.data) setSystem(systemQuery.data);
  }, [systemQuery.data, setSystem]);

  // If the WebSocket is not live (agent restarting, unsupported proxy), poll
  // the REST snapshot so the UI still shows real readings with an honest age.
  const latestQuery = useQuery({
    queryKey: ['telemetry-latest', baseUrl, token],
    queryFn: ({ signal }) => api.latest(signal),
    enabled: visible && canQuery && status !== 'live',
    refetchInterval: visible && canQuery && status !== 'live' ? 5000 : false,
    retry: 1,
    staleTime: 2000,
  });

  useEffect(() => {
    if (latestQuery.data) applySnapshot(latestQuery.data);
  }, [latestQuery.data, applySnapshot]);

  return <>{children}</>;
}
