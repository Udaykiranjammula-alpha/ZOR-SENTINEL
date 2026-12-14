import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { usePreferences } from '../../lib/store/preferences';
import { useConnection, useTelemetry } from '../../lib/store/telemetry';
import { TelemetrySocket } from '../../lib/realtime/socket';
import { api, configureClient } from '../../lib/api/client';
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

  useEffect(() => {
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
  }, [baseUrl, token, wsPath, staleAfterSeconds, visible, setStatus, noteFrame, applySnapshot, pushAlert]);

  // The contract exposes the process inventory on its own paginated endpoint,
  // not in the snapshot. Refresh it on the user's cadence while visible.
  const processesQuery = useQuery({
    queryKey: ['processes', 'inventory', baseUrl, token],
    queryFn: ({ signal }) => api.processes({ pageSize: 200, sortBy: 'cpu_percent' }, signal),
    enabled: visible && status !== 'unauthorized',
    refetchInterval: visible && status !== 'unauthorized' ? processRefreshSeconds * 1000 : false,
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
    enabled: visible && status !== 'unauthorized',
    refetchInterval: visible && status !== 'unauthorized' ? 60000 : false,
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
    enabled: visible && status !== 'live' && status !== 'unauthorized',
    refetchInterval: visible && status !== 'live' && status !== 'unauthorized' ? 5000 : false,
    retry: 1,
    staleTime: 2000,
  });

  useEffect(() => {
    if (latestQuery.data) applySnapshot(latestQuery.data);
  }, [latestQuery.data, applySnapshot]);

  return <>{children}</>;
}
