import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Info, PlugZap, RotateCcw, Save, ShieldCheck } from 'lucide-react';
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

interface FeedbackNote {
  tone: 'ok' | 'bad' | 'info';
  text: string;
}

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
  const [saveNote, setSaveNote] = useState<FeedbackNote | null>(null);
  const [testNote, setTestNote] = useState<FeedbackNote | null>(null);
  const [testing, setTesting] = useState(false);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [authAction, setAuthAction] = useState<'signin' | 'setup' | 'signout' | null>(null);
  const [authNote, setAuthNote] = useState<FeedbackNote | null>(null);
  const [signedInAs, setSignedInAs] = useState<string | null>(null);

  const [agentRetention, setAgentRetention] = useState('30');
  const [agentFastMs, setAgentFastMs] = useState('1000');
  const [agentProcMs, setAgentProcMs] = useState('3000');
  const [agentBatMs, setAgentBatMs] = useState('5000');
  const [agentSaving, setAgentSaving] = useState(false);
  const [agentNote, setAgentNote] = useState<FeedbackNote | null>(null);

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
      setAgentNote({ tone: 'ok', text: 'Agent retention and polling intervals updated.' });
      await agentSettingsQuery.refetch();
    } catch (error) {
      setAgentNote({ tone: 'bad', text: errorMessage(error) });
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
    setSaveNote({ tone: 'ok', text: 'Connection settings saved. The app is reconnecting now.' });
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
    setSaveNote({ tone: 'info', text: 'Connection reset to local defaults.' });
    setTestNote(null);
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
      setTestNote({
        tone: 'ok',
        text: `Agent answered: ${health.status}${health.version ? ` · v${health.version}` : ''} · collectors ${
          health.collectorsReady ? 'ready' : 'initializing'
        }${health.authInitialized ? ' · auth initialized' : ' · auth not initialized'}.`,
      });
    } catch (error) {
      setTestNote({ tone: 'bad', text: errorMessage(error) });
    } finally {
      configureClient(currentConfig());
      setTesting(false);
    }
  };

  const signIn = async (event: React.FormEvent) => {
    event.preventDefault();
    setAuthAction('signin');
    setAuthNote(null);
    try {
      const session = await api.login(username.trim(), password);
      setConnection({ token: session.accessToken });
      setDraft((current) => ({ ...current, token: session.accessToken }));
      setSignedInAs(session.username ?? username.trim());
      setPassword('');
      setAuthNote({ tone: 'ok', text: 'Signed in. The access token is stored in this browser.' });
      await authStatusQuery.refetch();
    } catch (error) {
      setAuthNote({ tone: 'bad', text: errorMessage(error) });
    } finally {
      setAuthAction(null);
    }
  };

  const createAccount = async () => {
    setAuthAction('setup');
    setAuthNote(null);
    try {
      const session = await api.setup(username.trim(), password);
      setConnection({ token: session.accessToken });
      setDraft((current) => ({ ...current, token: session.accessToken }));
      setSignedInAs(session.username ?? username.trim());
      setPassword('');
      setAuthNote({ tone: 'ok', text: 'Administrator account created and signed in.' });
      await authStatusQuery.refetch();
    } catch (error) {
      setAuthNote({ tone: 'bad', text: errorMessage(error) });
    } finally {
      setAuthAction(null);
    }
  };

  const signOut = async () => {
    setAuthAction('signout');
    try {
      await api.logout();
    } catch {
      // The session may already be gone; clearing the local token is enough.
    } finally {
      setConnection({ token: '' });
      setDraft((current) => ({ ...current, token: '' }));
      setSignedInAs(null);
      setAuthNote({ tone: 'info', text: 'Signed out. The stored token was removed.' });
      setAuthAction(null);
    }
  };

  const authStatus = authStatusQuery.data;
  const authBusy = authAction !== null;
  const needsSetup = Boolean(authStatus?.setupAllowed && !authStatus.initialized);
  const shortSetupPassword = needsSetup && password.length > 0 && password.length < 10;

  return (
    <div className="page-shell max-w-[1100px]">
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
                ariaLabel="Theme"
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
                className="field-input font-mono"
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
                className="field-input font-mono"
              />
            </Field>
            <Field label="WebSocket path" hint="default /ws/v1/telemetry">
              <input
                value={draft.websocketPath}
                onChange={(event) => setDraft((current) => ({ ...current, websocketPath: event.target.value }))}
                placeholder={DEFAULTS.websocketPath}
                spellCheck={false}
                className="field-input font-mono"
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
                  className="field-input tnum"
                />
              </Field>
              <Field label="Process refresh" hint="seconds">
                <input
                  type="number"
                  min={2}
                  max={60}
                  value={draft.processRefreshSeconds}
                  onChange={(event) => setDraft((current) => ({ ...current, processRefreshSeconds: event.target.value }))}
                  className="field-input tnum"
                />
              </Field>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button size="sm" variant="primary" onClick={saveConnection} iconLeft={<Save size={12} aria-hidden="true" />}>
                Save
              </Button>
              <Button
                size="sm"
                variant="secondary"
                loading={testing}
                onClick={() => void testConnection()}
                disabled={testing}
                iconLeft={<PlugZap size={12} aria-hidden="true" />}
              >
                {testing ? 'Testing…' : 'Test connection'}
              </Button>
              <Button size="sm" variant="ghost" onClick={resetConnection} iconLeft={<RotateCcw size={12} aria-hidden="true" />}>
                Reset
              </Button>
            </div>
            {(saveNote || testNote) && (
              <div className="flex flex-col items-start gap-1.5">
                <FeedbackPill note={saveNote} />
                <FeedbackPill note={testNote} />
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2 text-[11px] text-ink-muted">
              <span
                className={`badge ${
                  linkStatus === 'live' ? 'ok' : linkStatus === 'stale' ? 'warn' : linkStatus === 'unauthorized' ? 'bad' : ''
                }`}
              >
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
                className="field-input"
              />
            </Field>
            <Field label="Password" hint={needsSetup ? '10+ characters required' : '10+ characters for setup'}>
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete={needsSetup ? 'new-password' : 'current-password'}
                aria-invalid={shortSetupPassword || undefined}
                className="field-input"
              />
            </Field>
            {shortSetupPassword ? (
              <p className="text-[11px] text-warn">Administrator password must be at least 10 characters.</p>
            ) : needsSetup ? (
              <p className="text-[11px] text-ink-faint">
                {password.length >= 10
                  ? 'Meets the 10+ character minimum for administrator setup.'
                  : 'First-run administrator setup requires 10+ characters.'}
              </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="submit"
                size="sm"
                variant="primary"
                loading={authAction === 'signin'}
                disabled={authBusy || !username.trim() || !password}
                iconLeft={<ShieldCheck size={12} aria-hidden="true" />}
              >
                {authAction === 'signin' ? 'Working…' : 'Sign in'}
              </Button>
              {needsSetup && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  loading={authAction === 'setup'}
                  disabled={authBusy || !username.trim() || password.length < 10}
                  onClick={() => void createAccount()}
                >
                  Create administrator
                </Button>
              )}
              {(token !== '' || authStatus?.authenticated) && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  loading={authAction === 'signout'}
                  disabled={authBusy}
                  onClick={() => void signOut()}
                >
                  Sign out
                </Button>
              )}
            </div>
            <FeedbackPill note={authNote} />
          </form>

          <div className="inset-well space-y-2 p-3 text-[11px] text-ink-muted">
            <p>
              Status:{' '}
              <span className="font-medium text-ink">
                {authStatusQuery.isLoading
                  ? 'checking…'
                  : authStatusQuery.isError
                    ? 'unavailable'
                    : authStatus?.initialized
                      ? 'account initialized'
                      : 'no account yet'}
              </span>
              {authStatus?.authenticated ? ' · session active' : ''}
            </p>
            <p>
              Stored token: <span className="font-medium text-ink">{token === '' ? 'none' : 'yes'}</span>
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
        {agentSettingsQuery.isLoading ? (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="skeleton h-11 rounded-control" />
            ))}
          </div>
        ) : agentSettingsQuery.isError ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <FeedbackPill note={{ tone: 'bad', text: errorMessage(agentSettingsQuery.error) }} />
            <Button size="sm" variant="secondary" onClick={() => void agentSettingsQuery.refetch()}>
              Retry
            </Button>
          </div>
        ) : agentSettingsQuery.isSuccess ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Field label="Retention" hint="1..365 days">
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={agentRetention}
                  onChange={(event) => setAgentRetention(event.target.value)}
                  className="field-input tnum"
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
                  className="field-input tnum"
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
                  className="field-input tnum"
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
                  className="field-input tnum"
                />
              </Field>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="primary"
                loading={agentSaving}
                onClick={() => void saveAgentSettings()}
                disabled={agentSaving}
                iconLeft={<Save size={12} aria-hidden="true" />}
              >
                {agentSaving ? 'Saving…' : 'Save agent settings'}
              </Button>
              <FeedbackPill note={agentNote} />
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
          <div className="space-y-2.5">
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

function FeedbackPill({ note }: { note: FeedbackNote | null }) {
  if (!note) return null;
  const colorVar = note.tone === 'ok' ? '--ok' : note.tone === 'bad' ? '--bad' : null;
  return (
    <div
      role={note.tone === 'bad' ? 'alert' : 'status'}
      className="inline-flex max-w-full items-center gap-1.5 rounded-control border border-line bg-inset px-2.5 py-1 text-[11px]"
      style={
        colorVar
          ? {
              borderColor: `color-mix(in srgb, var(${colorVar}) 32%, var(--line))`,
              backgroundColor: `color-mix(in srgb, var(${colorVar}) 7%, var(--inset))`,
            }
          : undefined
      }
    >
      {note.tone === 'ok' ? (
        <CheckCircle2 size={12} className="shrink-0 text-ok" aria-hidden="true" />
      ) : note.tone === 'bad' ? (
        <AlertCircle size={12} className="shrink-0 text-bad" aria-hidden="true" />
      ) : (
        <Info size={12} className="shrink-0 text-ink-faint" aria-hidden="true" />
      )}
      <span className={note.tone === 'bad' ? 'text-bad' : 'text-ink-muted'}>{note.text}</span>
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
