import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { PlugZap, RotateCcw, Save, ShieldCheck } from 'lucide-react';
import { api, configureClient, currentConfig, errorMessage } from '../../lib/api/client';
import type { Appearance } from '../../lib/store/preferences';
import { defaultBaseUrl, usePreferences } from '../../lib/store/preferences';
import { useConnection } from '../../lib/store/telemetry';
import { Button } from '../ui/Button';
import { Panel } from '../ui/Panel';
import { Switch } from '../ui/Switch';
import { SegmentedControl } from '../ui/SegmentedControl';

const DEFAULTS = {
  baseUrl: defaultBaseUrl(),
  websocketPath: '/ws/v1/telemetry',
  staleAfterSeconds: 6,
  processRefreshSeconds: 5,
};

export function SettingsPage() {
  const appearance = usePreferences((state) => state.appearance);
  const setAppearance = usePreferences((state) => state.setAppearance);
  const reduceMotion = usePreferences((state) => state.reduceMotion);
  const setReduceMotion = usePreferences((state) => state.setReduceMotion);
  const showLocalRules = usePreferences((state) => state.showLocalRules);
  const setShowLocalRules = usePreferences((state) => state.setShowLocalRules);
  const baseUrl = usePreferences((state) => state.baseUrl);
  const token = usePreferences((state) => state.token);
  const websocketPath = usePreferences((state) => state.websocketPath);
  const staleAfterSeconds = usePreferences((state) => state.staleAfterSeconds);
  const processRefreshSeconds = usePreferences((state) => state.processRefreshSeconds);
  const setConnection = usePreferences((state) => state.setConnection);
  const setStaleAfterSeconds = usePreferences((state) => state.setStaleAfterSeconds);
  const setProcessRefreshSeconds = usePreferences((state) => state.setProcessRefreshSeconds);
  const linkStatus = useConnection((state) => state.status);

  const [draft, setDraft] = useState({
    baseUrl,
    token,
    websocketPath,
    staleAfterSeconds: String(staleAfterSeconds),
    processRefreshSeconds: String(processRefreshSeconds),
  });
  const [saveNote, setSaveNote] = useState<string | null>(null);
  const [testNote, setTestNote] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authNote, setAuthNote] = useState<string | null>(null);
  const [signedInAs, setSignedInAs] = useState<string | null>(null);

  const [agentRetention, setAgentRetention] = useState('30');
  const [agentFastMs, setAgentFastMs] = useState('1000');
  const [agentProcMs, setAgentProcMs] = useState('3000');
  const [agentBatMs, setAgentBatMs] = useState('5000');
  const [agentSaving, setAgentSaving] = useState(false);
  const [agentNote, setAgentNote] = useState<string | null>(null);

  const healthQuery = useQuery({
    queryKey: ['health', baseUrl, token],
    queryFn: ({ signal }) => api.health(signal),
    refetchInterval: 15000,
    retry: 1,
  });

  const authStatusQuery = useQuery({
    queryKey: ['auth-status', baseUrl],
    queryFn: ({ signal }) => api.authStatus(signal),
    staleTime: 30000,
    retry: 0,
  });

  const agentSettingsQuery = useQuery({
    queryKey: ['agent-settings', baseUrl, token],
    queryFn: ({ signal }) => api.settings(signal),
    enabled: token !== '' || authStatusQuery.data?.authenticated === true,
    staleTime: 30000,
    retry: 0,
  });

  useEffect(() => {
    if (!agentSettingsQuery.data) return;
    const s = agentSettingsQuery.data;
    if (s.retentionDays !== null) setAgentRetention(String(s.retentionDays));
    if (s.fastIntervalMs !== null) setAgentFastMs(String(s.fastIntervalMs));
    if (s.processesIntervalMs !== null) setAgentProcMs(String(s.processesIntervalMs));
    if (s.batteryIntervalMs !== null) setAgentBatMs(String(s.batteryIntervalMs));
  }, [agentSettingsQuery.data]);

  const saveAgentSettings = async () => {
    setAgentSaving(true);
    setAgentNote(null);
    try {
      await api.patchSettings({
        retention_days: Math.min(365, Math.max(1, Number(agentRetention) || 30)),
        fast_interval_ms: Math.min(10000, Math.max(500, Number(agentFastMs) || 1000)),
        processes_interval_ms: Math.min(30000, Math.max(1000, Number(agentProcMs) || 3000)),
        battery_interval_ms: Math.min(60000, Math.max(2000, Number(agentBatMs) || 5000)),
      });
      setAgentNote('Agent retention and polling intervals updated.');
      await agentSettingsQuery.refetch();
    } catch (error) {
      setAgentNote(errorMessage(error));
    } finally {
      setAgentSaving(false);
    }
  };

  const saveConnection = () => {
    setConnection({
      baseUrl: draft.baseUrl.trim() || DEFAULTS.baseUrl,
      token: draft.token.trim(),
      websocketPath: draft.websocketPath.trim() || DEFAULTS.websocketPath,
    });
    setStaleAfterSeconds(Number(draft.staleAfterSeconds) || DEFAULTS.staleAfterSeconds);
    setProcessRefreshSeconds(Number(draft.processRefreshSeconds) || DEFAULTS.processRefreshSeconds);
    setSaveNote('Connection settings saved. The app is reconnecting now.');
    setTestNote(null);
  };

  const resetConnection = () => {
    setDraft({
      baseUrl: DEFAULTS.baseUrl,
      token: '',
      websocketPath: DEFAULTS.websocketPath,
      staleAfterSeconds: String(DEFAULTS.staleAfterSeconds),
      processRefreshSeconds: String(DEFAULTS.processRefreshSeconds),
    });
    setConnection({ ...DEFAULTS, token: '' });
    setStaleAfterSeconds(DEFAULTS.staleAfterSeconds);
    setProcessRefreshSeconds(DEFAULTS.processRefreshSeconds);
    setSaveNote('Connection reset to local defaults.');
  };

  const testConnection = async () => {
    setTesting(true);
    setTestNote(null);
    configureClient({
      baseUrl: draft.baseUrl.trim() || DEFAULTS.baseUrl,
      token: draft.token.trim() === '' ? null : draft.token.trim(),
    });
    try {
      const health = await api.health();
      setTestNote(
        `Agent answered: ${health.status}${health.version ? ` · v${health.version}` : ''} · collectors ${
          health.collectorsReady ? 'ready' : 'initializing'
        }${health.authInitialized ? ' · auth initialized' : ' · auth not initialized'}.`,
      );
    } catch (error) {
      setTestNote(errorMessage(error));
    } finally {
      configureClient(currentConfig());
      setTesting(false);
    }
  };

  const signIn = async (event: React.FormEvent) => {
    event.preventDefault();
    setAuthBusy(true);
    setAuthNote(null);
    try {
      const session = await api.login(username.trim(), password);
      setConnection({ token: session.accessToken });
      setDraft((current) => ({ ...current, token: session.accessToken }));
      setSignedInAs(session.username ?? username.trim());
      setPassword('');
      setAuthNote('Signed in. The access token is stored in this browser.');
      await authStatusQuery.refetch();
    } catch (error) {
      setAuthNote(errorMessage(error));
    } finally {
      setAuthBusy(false);
    }
  };

  const createAccount = async () => {
    setAuthBusy(true);
    setAuthNote(null);
    try {
      const session = await api.setup(username.trim(), password);
      setConnection({ token: session.accessToken });
      setDraft((current) => ({ ...current, token: session.accessToken }));
      setSignedInAs(session.username ?? username.trim());
      setPassword('');
      setAuthNote('Administrator account created and signed in.');
      await authStatusQuery.refetch();
    } catch (error) {
      setAuthNote(errorMessage(error));
    } finally {
      setAuthBusy(false);
    }
  };

  const signOut = async () => {
    setAuthBusy(true);
    try {
      await api.logout();
    } catch {
      // The session may already be gone; clearing the local token is enough.
    } finally {
      setConnection({ token: '' });
      setDraft((current) => ({ ...current, token: '' }));
      setSignedInAs(null);
      setAuthNote('Signed out. The stored token was removed.');
      setAuthBusy(false);
    }
  };

  const authStatus = authStatusQuery.data;

  return (
    <div className="mx-auto max-w-[1100px] space-y-4 p-6">
      <div>
        <h2 className="text-lg font-semibold text-ink">Settings</h2>
        <p className="text-xs text-ink-muted">Appearance, connection and agent access</p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Appearance">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-ink">Theme</p>
                <p className="text-[11px] text-ink-muted">Follow the system or pick a fixed appearance.</p>
              </div>
              <SegmentedControl<Appearance>
                value={appearance}
                onChange={setAppearance}
                options={[
                  { value: 'system', label: 'System' },
                  { value: 'light', label: 'Light' },
                  { value: 'dark', label: 'Dark' },
                ]}
              />
            </div>
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-ink">Reduce motion</p>
                <p className="text-[11px] text-ink-muted">Shortens transitions and stops animated chart updates.</p>
              </div>
              <Switch checked={reduceMotion} onChange={setReduceMotion} label="Reduce motion" />
            </div>
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-ink">Local threshold rules</p>
                <p className="text-[11px] text-ink-muted">
                  Evaluate alerts in this browser from real readings. Labelled as local rules.
                </p>
              </div>
              <Switch checked={showLocalRules} onChange={setShowLocalRules} label="Local threshold rules" />
            </div>
          </div>
        </Panel>

        <Panel title="Agent connection" subtitle="HTTP and WebSocket">
          <div className="space-y-3">
            <Field label="Agent address" hint="HTTP base URL">
              <input
                value={draft.baseUrl}
                onChange={(event) => setDraft((current) => ({ ...current, baseUrl: event.target.value }))}
                placeholder={DEFAULTS.baseUrl}
                spellCheck={false}
                className="h-7 w-full rounded-control border border-line bg-inset px-2 font-mono text-[11px] text-ink outline-none focus:border-line-strong"
              />
            </Field>
            <Field label="Access token" hint="Bearer token, stored locally">
              <input
                type="password"
                value={draft.token}
                onChange={(event) => setDraft((current) => ({ ...current, token: event.target.value }))}
                placeholder="paste the access token from sign-in"
                autoComplete="off"
                spellCheck={false}
                className="h-7 w-full rounded-control border border-line bg-inset px-2 font-mono text-[11px] text-ink outline-none focus:border-line-strong"
              />
            </Field>
            <Field label="WebSocket path" hint="default /ws/v1/telemetry">
              <input
                value={draft.websocketPath}
                onChange={(event) => setDraft((current) => ({ ...current, websocketPath: event.target.value }))}
                placeholder={DEFAULTS.websocketPath}
                spellCheck={false}
                className="h-7 w-full rounded-control border border-line bg-inset px-2 font-mono text-[11px] text-ink outline-none focus:border-line-strong"
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Stale after" hint="seconds">
                <input
                  type="number"
                  min={3}
                  max={120}
                  value={draft.staleAfterSeconds}
                  onChange={(event) => setDraft((current) => ({ ...current, staleAfterSeconds: event.target.value }))}
                  className="h-7 w-full rounded-control border border-line bg-inset px-2 text-[11px] text-ink outline-none focus:border-line-strong tnum"
                />
              </Field>
              <Field label="Process refresh" hint="seconds">
                <input
                  type="number"
                  min={2}
                  max={60}
                  value={draft.processRefreshSeconds}
                  onChange={(event) => setDraft((current) => ({ ...current, processRefreshSeconds: event.target.value }))}
                  className="h-7 w-full rounded-control border border-line bg-inset px-2 text-[11px] text-ink outline-none focus:border-line-strong tnum"
                />
              </Field>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button size="sm" onClick={saveConnection} iconLeft={<Save size={12} />}>
                Save
              </Button>
              <Button size="sm" variant="secondary" onClick={() => void testConnection()} disabled={testing} iconLeft={<PlugZap size={12} />}>
                {testing ? 'Testing…' : 'Test connection'}
              </Button>
              <Button size="sm" variant="ghost" onClick={resetConnection} iconLeft={<RotateCcw size={12} />}>
                Reset
              </Button>
            </div>
            {saveNote && <p className="text-[11px] text-ink-muted">{saveNote}</p>}
            {testNote && <p className="text-[11px] text-ink-muted">{testNote}</p>}
            <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2 text-[11px] text-ink-muted">
              <span className={`badge ${linkStatus === 'live' ? 'ok' : linkStatus === 'stale' ? 'warn' : linkStatus === 'unauthorized' ? 'bad' : ''}`}>
                {linkStatus}
              </span>
              <span>
                {linkStatus === 'disconnected'
                  ? healthQuery.isError
                    ? errorMessage(healthQuery.error)
                    : 'Agent offline · waiting to reconnect…'
                  : healthQuery.isSuccess
                    ? `Agent ${healthQuery.data.status} · collectors ${healthQuery.data.collectorsReady ? 'ready' : 'initializing'}`
                    : healthQuery.isError
                      ? errorMessage(healthQuery.error)
                      : 'Checking the agent…'}
              </span>
            </div>
          </div>
        </Panel>
      </div>

      <Panel title="Agent sign-in" subtitle="Bearer session">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <form onSubmit={signIn} className="space-y-3">
            <Field label="Username">
              <input
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                autoComplete="username"
                className="h-7 w-full rounded-control border border-line bg-inset px-2 text-[11px] text-ink outline-none focus:border-line-strong"
              />
            </Field>
            <Field label="Password">
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                className="h-7 w-full rounded-control border border-line bg-inset px-2 text-[11px] text-ink outline-none focus:border-line-strong"
              />
            </Field>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" size="sm" disabled={authBusy || !username.trim() || !password} iconLeft={<ShieldCheck size={12} />}>
                {authBusy ? 'Working…' : 'Sign in'}
              </Button>
              {authStatus?.setupAllowed && !authStatus.initialized && (
                <Button type="button" size="sm" variant="secondary" disabled={authBusy || !username.trim() || password.length < 10} onClick={() => void createAccount()}>
                  Create administrator
                </Button>
              )}
              {(token !== '' || authStatus?.authenticated) && (
                <Button type="button" size="sm" variant="ghost" disabled={authBusy} onClick={() => void signOut()}>
                  Sign out
                </Button>
              )}
            </div>
            {authStatus?.setupAllowed && !authStatus.initialized && password.length > 0 && password.length < 10 && (
              <p className="text-[11px] text-warn">Administrator password must be at least 10 characters.</p>
            )}
            {authNote && <p className="text-[11px] text-ink-muted">{authNote}</p>}
          </form>

          <div className="space-y-2 text-[11px] text-ink-muted">
            <p>
              Status:{' '}
              {authStatusQuery.isLoading
                ? 'checking…'
                : authStatusQuery.isError
                  ? 'unavailable'
                  : authStatus?.initialized
                    ? 'account initialized'
                    : 'no account yet'}
              {authStatus?.authenticated ? ' · session active' : ''}
            </p>
            <p>
              Stored token: <span className="text-ink">{token === '' ? 'none' : 'yes'}</span>
              {signedInAs ? ` · ${signedInAs}` : ''}
            </p>
            <p>
              The token is kept in this browser's local storage under <code className="font-mono">zor.ui.v1</code>.
              Use a private browser profile on a shared computer, and clear the token when you finish.
            </p>
            <p>
              The agent only accepts requests from its allow-listed origins. The default dev origin is
              <code className="font-mono"> http://127.0.0.1:5173</code>.
            </p>
          </div>
        </div>
      </Panel>

      <Panel title="Agent configuration" subtitle="SQLite retention and collector cadence">
        {agentSettingsQuery.isSuccess ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Field label="Retention" hint="1..365 days">
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={agentRetention}
                  onChange={(event) => setAgentRetention(event.target.value)}
                  className="h-7 w-full rounded-control border border-line bg-inset px-2 text-[11px] text-ink outline-none focus:border-line-strong tnum"
                />
              </Field>
              <Field label="Fast interval" hint="500..10000 ms">
                <input
                  type="number"
                  min={500}
                  max={10000}
                  step={100}
                  value={agentFastMs}
                  onChange={(event) => setAgentFastMs(event.target.value)}
                  className="h-7 w-full rounded-control border border-line bg-inset px-2 text-[11px] text-ink outline-none focus:border-line-strong tnum"
                />
              </Field>
              <Field label="Processes interval" hint="1000..30000 ms">
                <input
                  type="number"
                  min={1000}
                  max={30000}
                  step={500}
                  value={agentProcMs}
                  onChange={(event) => setAgentProcMs(event.target.value)}
                  className="h-7 w-full rounded-control border border-line bg-inset px-2 text-[11px] text-ink outline-none focus:border-line-strong tnum"
                />
              </Field>
              <Field label="Battery interval" hint="2000..60000 ms">
                <input
                  type="number"
                  min={2000}
                  max={60000}
                  step={500}
                  value={agentBatMs}
                  onChange={(event) => setAgentBatMs(event.target.value)}
                  className="h-7 w-full rounded-control border border-line bg-inset px-2 text-[11px] text-ink outline-none focus:border-line-strong tnum"
                />
              </Field>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" onClick={() => void saveAgentSettings()} disabled={agentSaving} iconLeft={<Save size={12} />}>
                {agentSaving ? 'Saving…' : 'Save agent settings'}
              </Button>
              {agentNote && <span className="text-[11px] text-ink-muted">{agentNote}</span>}
            </div>
          </div>
        ) : (
          <p className="text-[11px] text-ink-muted">
            Sign in to view or update host retention and polling intervals.
          </p>
        )}
      </Panel>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="About">
          <dl className="space-y-1.5 text-[11px]">
            <Row label="Application" value="ZOR Sentinel frontend 0.1.0" />
            <Row label="Contract" value="shared/api-contract.md v1.0.0" />
            <Row label="Agent version" value={healthQuery.data?.version ?? '—'} />
            <Row label="Agent service" value={healthQuery.data?.service ?? '—'} />
            <Row label="Authentication" value={healthQuery.data?.authInitialized ? 'initialized' : 'not initialized'} />
          </dl>
        </Panel>

        <Panel title="Reset this browser" subtitle="Local preferences only">
          <div className="space-y-2">
            <p className="text-[11px] text-ink-muted">
              Clears the saved appearance, connection address, token and layout for this origin. It does not
              change the agent or the host.
            </p>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                window.localStorage.removeItem('zor.ui.v1');
                window.location.reload();
              }}
            >
              Clear saved settings
            </Button>
          </div>
        </Panel>
      </div>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 flex items-baseline justify-between gap-2">
        <span className="text-[11px] font-medium text-ink">{label}</span>
        {hint && <span className="text-[10px] text-ink-faint">{hint}</span>}
      </span>
      {children}
    </label>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="text-right font-medium text-ink">{value}</dd>
    </div>
  );
}
