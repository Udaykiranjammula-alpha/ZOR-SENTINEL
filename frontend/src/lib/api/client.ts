/**
 * Centralised typed HTTP client for the ZOR Sentinel agent.
 *
 * No component calls `fetch` directly. The base URL and bearer token are read
 * from the settings store at request time, so a remote agent (for example over
 * a private tailnet) can be reached without rebuilding the UI.
 */

import type {
  AlertEntry,
  AuditEntry,
  AuthSession,
  AuthStatus,
  Capabilities,
  CommandChallenge,
  HealthInfo,
  HistoryResponse,
  NetworkConnection,
  ProcessEntry,
  ServiceEntry,
  StartupEntry,
  SystemInfo,
  TelemetrySnapshot,
  UserSettings,
} from './types';
import {
  ContractError,
  normalizeHistory,
  normalizeProcesses,
  normalizeSnapshot,
} from './normalize';
import { defaultBaseUrl } from '../store/preferences';

export type ApiErrorKind = 'network' | 'timeout' | 'auth' | 'forbidden' | 'unsupported' | 'server' | 'contract' | 'notfound';

export class ApiError extends Error {
  override name = 'ApiError';
  constructor(
    message: string,
    readonly kind: ApiErrorKind,
    readonly status: number | null = null,
    readonly code: string | null = null,
  ) {
    super(message);
  }

  get isTransient(): boolean {
    return this.kind === 'network' || this.kind === 'timeout' || this.kind === 'server';
  }
}

/** Paths from shared/api-contract.md. */
export const ENDPOINTS = {
  health: '/api/v1/health',
  authStatus: '/api/v1/auth/status',
  authSetup: '/api/v1/auth/setup',
  authLogin: '/api/v1/auth/login',
  authLogout: '/api/v1/auth/logout',
  system: '/api/v1/system',
  capabilities: '/api/v1/capabilities',
  latest: '/api/v1/metrics',
  history: '/api/v1/history',
  historyExport: '/api/v1/history/export',
  alerts: '/api/v1/alerts',
  services: '/api/v1/services',
  startup: '/api/v1/startup',
  processes: '/api/v1/processes',
  network: '/api/v1/network',
  settings: '/api/v1/settings',
  audit: '/api/v1/audit',
  challenge: '/api/v1/commands/challenge',
  shutdown: '/api/v1/system/shutdown',
  restart: '/api/v1/system/restart',
  telemetrySocket: '/ws/v1/telemetry',
} as const;

export interface ClientConfig {
  baseUrl: string;
  token: string | null;
  csrfToken?: string | null;
}

export function normalizeBaseUrl(input: string): string {
  const trimmed = input.trim();
  if (trimmed === '') return defaultBaseUrl();
  const withScheme = /^[a-z]+:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  return withScheme.replace(/\/+$/, '');
}

export function websocketUrl(baseUrl: string, path: string): string {
  const base = normalizeBaseUrl(baseUrl).replace(/^http/i, 'ws');
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return new URL(base + cleanPath).toString();
}

let config: ClientConfig = { baseUrl: defaultBaseUrl(), token: null, csrfToken: null };

export function configureClient(next: Partial<ClientConfig>): void {
  config = { ...config, ...next };
}

export function currentConfig(): ClientConfig {
  return config;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  timeoutMs?: number;
}

function errorFromBody(status: number, text: string): ApiError {
  let code: string | null = null;
  let message = `The agent responded with ${status}.`;
  try {
    const parsed = JSON.parse(text) as { error?: { message?: string; code?: string } };
    if (parsed.error) {
      code = typeof parsed.error.code === 'string' ? parsed.error.code : null;
      if (typeof parsed.error.message === 'string' && parsed.error.message.trim() !== '') {
        message = parsed.error.message;
      }
    }
  } catch {
    if (text.trim() !== '') message = text.trim().slice(0, 300);
  }
  const kind: ApiErrorKind =
    status === 401
      ? 'auth'
      : status === 403
        ? code === 'PERMISSION_DENIED' || code === 'PROTECTED_PROCESS'
          ? 'forbidden'
          : 'auth'
        : status === 404
          ? 'notfound'
          : status === 405 || status === 501
            ? 'unsupported'
            : 'server';
  return new ApiError(message, kind, status, code);
}

async function request(path: string, options: RequestOptions = {}): Promise<unknown> {
  const { method = 'GET', body, timeoutMs = 8000 } = options;
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  options.signal?.addEventListener('abort', onExternalAbort);

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (config.token) {
    headers.Authorization = `Bearer ${config.token}`;
  } else if (config.csrfToken && method !== 'GET') {
    headers['X-CSRF-Token'] = config.csrfToken;
  }

  try {
    const response = await fetch(normalizeBaseUrl(config.baseUrl) + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
      cache: 'no-store',
      credentials: 'include',
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw errorFromBody(response.status, text);
    }
    if (response.status === 204) return null;
    const text = await response.text();
    if (text.trim() === '') return null;
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new ApiError('The agent returned a response that is not JSON.', 'contract', response.status);
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof DOMException && error.name === 'AbortError') {
      if (options.signal?.aborted) throw new ApiError('Request cancelled.', 'network');
      throw new ApiError('The agent did not answer in time.', 'timeout');
    }
    throw new ApiError(
      'Cannot reach the agent. Check that it is running and that the address is correct.',
      'network',
    );
  } finally {
    window.clearTimeout(timeout);
    options.signal?.removeEventListener('abort', onExternalAbort);
  }
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ApiError(`Malformed ${label} response from the agent.`, 'contract');
  }
  return value as Record<string, unknown>;
}

function text(raw: Record<string, unknown>, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = raw[key];
    if (typeof value === 'string' && value.trim() !== '') return value;
  }
  return null;
}

function integer(raw: Record<string, unknown>, key: string): number | null {
  const value = raw[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function query(params: Record<string, string | number | boolean | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === '') continue;
    search.set(key, String(value));
  }
  const encoded = search.toString();
  return encoded === '' ? '' : `?${encoded}`;
}

export interface ProcessQuery {
  page?: number;
  pageSize?: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  search?: string;
  status?: string;
}

export interface ServiceQuery {
  page?: number;
  pageSize?: number;
  search?: string;
  status?: string;
  startType?: string;
}

export interface StartupQuery {
  search?: string;
  scope?: string;
  enabled?: string;
}

export const api = {
  async health(signal?: AbortSignal): Promise<HealthInfo> {
    const raw = asRecord(await request(ENDPOINTS.health, { signal, timeoutMs: 4000 }), 'health');
    const status = raw['status'];
    return {
      status: status === 'ok' || status === 'degraded' || status === 'error' ? status : 'degraded',
      service: text(raw, 'service'),
      version: text(raw, 'api_version', 'version'),
      hostname: text(raw, 'hostname'),
      collectorsReady: raw['collectors_ready'] === true,
      authInitialized: raw['auth_initialized'] === true,
      freshness: text(raw, 'freshness'),
    };
  },

  async authStatus(signal?: AbortSignal): Promise<AuthStatus> {
    const raw = asRecord(await request(ENDPOINTS.authStatus, { signal }), 'auth status');
    return {
      initialized: raw['initialized'] === true,
      authenticated: raw['authenticated'] === true,
      setupAllowed: raw['setup_allowed'] === true,
      username: text(raw, 'username'),
    };
  },

  async login(username: string, password: string): Promise<AuthSession> {
    const raw = asRecord(
      await request(ENDPOINTS.authLogin, { method: 'POST', body: { username, password }, timeoutMs: 10000 }),
      'login',
    );
    const sess = readSession(raw);
    config = { ...config, csrfToken: sess.csrfToken };
    return sess;
  },

  async setup(username: string, password: string): Promise<AuthSession> {
    const raw = asRecord(
      await request(ENDPOINTS.authSetup, { method: 'POST', body: { username, password }, timeoutMs: 10000 }),
      'setup',
    );
    const sess = readSession(raw);
    config = { ...config, csrfToken: sess.csrfToken };
    return sess;
  },

  async logout(): Promise<void> {
    await request(ENDPOINTS.authLogout, { method: 'POST' });
    config = { ...config, csrfToken: null };
  },

  async system(signal?: AbortSignal): Promise<SystemInfo> {
    const raw = asRecord(await request(ENDPOINTS.system, { signal }), 'system');
    const os = asRecord(raw['os'] ?? {}, 'system.os');
    const cpu = asRecord(raw['cpu'] ?? {}, 'system.cpu');
    const memory = asRecord(raw['memory'] ?? {}, 'system.memory');
    return {
      hostname: text(raw, 'hostname'),
      os: text(os, 'name'),
      osVersion: text(os, 'version'),
      arch: text(os, 'architecture'),
      uptimeSeconds: integer(raw, 'uptime_seconds'),
      bootTime: text(raw, 'boot_time_utc'),
      cpuModel: text(cpu, 'model'),
      physicalCores: integer(cpu, 'physical_cores'),
      logicalCores: integer(cpu, 'logical_cores'),
      maxClockMhz: integer(cpu, 'max_clock_mhz'),
      totalMemoryBytes: integer(memory, 'total_physical_bytes'),
      ratedSpeedMts: integer(memory, 'rated_speed_mts'),
      configuredSpeedMts: integer(memory, 'configured_speed_mts'),
      powerSource: text(raw, 'power_source'),
    };
  },

  async capabilities(signal?: AbortSignal): Promise<Capabilities> {
    const raw = asRecord(await request(ENDPOINTS.capabilities, { signal }), 'capabilities');
    const featuresRaw = asRecord(raw['features'] ?? {}, 'capabilities.features');
    const features: Capabilities['features'] = {};
    for (const [name, value] of Object.entries(featuresRaw)) {
      const item = asRecord(value, `capabilities.${name}`);
      const status = text(item, 'status');
      features[name] = {
        supported: item['supported'] === true,
        status: status ?? 'unavailable',
        source: text(item, 'source'),
        requiresAdmin: item['requires_admin'] === true,
        reason: text(item, 'reason'),
      };
    }
    return {
      platform: text(raw, 'platform') ?? 'unknown',
      elevated: raw['is_elevated'] === true,
      features,
    };
  },

  async latest(signal?: AbortSignal): Promise<TelemetrySnapshot> {
    try {
      return normalizeSnapshot(await request(ENDPOINTS.latest, { signal }));
    } catch (error) {
      if (error instanceof ContractError) throw new ApiError(error.message, 'contract');
      throw error;
    }
  },

  async history(
    params: { from?: string; to?: string; resolution?: 'auto' | '1s' | '10s' | '1m'; limit?: number },
    signal?: AbortSignal,
  ): Promise<HistoryResponse> {
    const suffix = query({
      from: params.from,
      to: params.to,
      resolution: params.resolution,
      limit: params.limit,
    });
    try {
      return normalizeHistory(await request(ENDPOINTS.history + suffix, { signal, timeoutMs: 12000 }));
    } catch (error) {
      if (error instanceof ContractError) throw new ApiError(error.message, 'contract');
      throw error;
    }
  },

  async exportHistoryCsv(params: { from?: string; to?: string; resolution?: string }): Promise<{ blob: Blob; filename: string }> {
    const suffix = query({ from: params.from, to: params.to, resolution: params.resolution, format: 'csv' });
    const headers: Record<string, string> = { Accept: 'text/csv' };
    if (config.token) headers.Authorization = `Bearer ${config.token}`;
    let response: Response;
    try {
      response = await fetch(normalizeBaseUrl(config.baseUrl) + ENDPOINTS.historyExport + suffix, {
        headers,
        credentials: 'include',
        cache: 'no-store',
      });
    } catch {
      throw new ApiError('Cannot reach the agent to export history.', 'network');
    }
    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw errorFromBody(response.status, body);
    }
    const disposition = response.headers.get('Content-Disposition') ?? '';
    const match = /filename="?([^";]+)"?/.exec(disposition);
    return {
      blob: await response.blob(),
      filename: match?.[1] ?? 'zor-sentinel-history.csv',
    };
  },

  async alerts(
    params: { state?: string; severity?: string; page?: number; pageSize?: number } = {},
    signal?: AbortSignal,
  ): Promise<{ items: AlertEntry[]; total: number }> {
    const suffix = query({
      state: params.state ?? 'all',
      severity: params.severity ?? 'all',
      page: params.page ?? 1,
      page_size: params.pageSize ?? 100,
    });
    const raw = asRecord(await request(ENDPOINTS.alerts + suffix, { signal }), 'alerts');
    const items = list(raw['items']).map(normalizeAlert).filter((item): item is AlertEntry => item !== null);
    const pagination = asRecord(raw['pagination'] ?? {}, 'alerts.pagination');
    return { items, total: integer(pagination, 'total_items') ?? items.length };
  },

  async acknowledgeAlert(id: string, note?: string): Promise<AlertEntry> {
    const raw = asRecord(
      await request(`${ENDPOINTS.alerts}/${encodeURIComponent(id)}/acknowledge`, {
        method: 'POST',
        body: note ? { note } : {},
      }),
      'alert',
    );
    const alert = normalizeAlert(raw);
    if (!alert) throw new ApiError('Malformed alert response.', 'contract');
    return alert;
  },

  async services(params: ServiceQuery = {}, signal?: AbortSignal): Promise<{
    items: ServiceEntry[];
    total: number;
    summary: { total: number; running: number; stopped: number } | null;
  }> {
    const suffix = query({
      page: params.page ?? 1,
      page_size: params.pageSize ?? 100,
      search: params.search,
      status: params.status ?? 'all',
      start_type: params.startType ?? 'all',
    });
    const raw = asRecord(await request(ENDPOINTS.services + suffix, { signal, timeoutMs: 12000 }), 'services');
    const items = list(raw['items']).map(normalizeService).filter((item): item is ServiceEntry => item !== null);
    const pagination = asRecord(raw['pagination'] ?? {}, 'services.pagination');
    const summaryRaw = typeof raw['summary'] === 'object' && raw['summary'] !== null
      ? (raw['summary'] as Record<string, unknown>)
      : null;
    return {
      items,
      total: integer(pagination, 'total_items') ?? items.length,
      summary: summaryRaw
        ? {
            total: integer(summaryRaw, 'total') ?? 0,
            running: integer(summaryRaw, 'running') ?? 0,
            stopped: integer(summaryRaw, 'stopped') ?? 0,
          }
        : null,
    };
  },

  async startup(params: StartupQuery = {}, signal?: AbortSignal): Promise<StartupEntry[]> {
    const suffix = query({
      search: params.search,
      scope: params.scope ?? 'all',
      enabled: params.enabled ?? 'all',
    });
    const raw = asRecord(await request(ENDPOINTS.startup + suffix, { signal, timeoutMs: 12000 }), 'startup');
    return list(raw['items']).map(normalizeStartup).filter((item): item is StartupEntry => item !== null);
  },

  async processes(params: ProcessQuery = {}, signal?: AbortSignal): Promise<{ items: ProcessEntry[]; total: number }> {
    const suffix = query({
      page: params.page ?? 1,
      page_size: params.pageSize ?? 100,
      sort_by: params.sortBy ?? 'cpu_percent',
      sort_order: params.sortOrder ?? 'desc',
      search: params.search,
      status: params.status ?? 'all',
    });
    const raw = asRecord(await request(ENDPOINTS.processes + suffix, { signal, timeoutMs: 12000 }), 'processes');
    const items = normalizeProcesses(raw);
    const pagination = asRecord(raw['pagination'] ?? {}, 'processes.pagination');
    return { items, total: integer(pagination, 'total_items') ?? items.length };
  },

  async networkConnections(
    params: { page?: number; pageSize?: number; search?: string; protocol?: 'all' | 'tcp' | 'udp' } = {},
    signal?: AbortSignal,
  ): Promise<{
    connections: NetworkConnection[];
    total: number;
  }> {
    const suffix = query({
      page: params.page ?? 1,
      page_size: params.pageSize ?? 50,
      protocol: params.protocol && params.protocol !== 'all' ? params.protocol : undefined,
      search: params.search,
    });
    const raw = asRecord(await request(ENDPOINTS.network + suffix, { signal, timeoutMs: 12000 }), 'network');
    const connections = list(raw['connections']).map((item): NetworkConnection | null => {
      if (typeof item !== 'object' || item === null) return null;
      const record = item as Record<string, unknown>;
      const protocol = text(record, 'protocol');
      return {
        protocol: protocol === 'udp' ? 'udp' : 'tcp',
        localAddress: text(record, 'local_address') ?? '',
        localPort: integer(record, 'local_port') ?? 0,
        remoteAddress: text(record, 'remote_address'),
        remotePort: integer(record, 'remote_port'),
        state: text(record, 'state'),
        pid: integer(record, 'pid'),
        processName: text(record, 'process_name'),
      };
    }).filter((item): item is NetworkConnection => item !== null);
    const pagination = asRecord(raw['connections_pagination'] ?? {}, 'network.pagination');
    return { connections, total: integer(pagination, 'total_items') ?? connections.length };
  },

  async audit(params: { page?: number; pageSize?: number } = {}, signal?: AbortSignal): Promise<{
    items: AuditEntry[];
    total: number;
  }> {
    const suffix = query({
      page: params.page ?? 1,
      page_size: params.pageSize ?? 25,
    });
    const raw = asRecord(await request(ENDPOINTS.audit + suffix, { signal }), 'audit');
    const items = list(raw['items'])
      .map((item): AuditEntry | null => {
        if (typeof item !== 'object' || item === null) return null;
        const record = item as Record<string, unknown>;
        const id = integer(record, 'id');
        const action = text(record, 'action');
        if (id === null || !action) return null;
        const outcomeRaw = text(record, 'outcome');
        const outcome: AuditEntry['outcome'] =
          outcomeRaw === 'denied' || outcomeRaw === 'failed' ? outcomeRaw : 'success';
        const detailsRaw = record['details'];
        return {
          id,
          timestamp: text(record, 'timestamp_utc') ?? '',
          actor: text(record, 'actor'),
          clientIp: text(record, 'client_ip'),
          action,
          target: text(record, 'target'),
          outcome,
          details: typeof detailsRaw === 'object' && detailsRaw !== null ? (detailsRaw as Record<string, unknown>) : {},
        };
      })
      .filter((item): item is AuditEntry => item !== null);
    const pagination = asRecord(raw['pagination'] ?? {}, 'audit.pagination');
    return { items, total: integer(pagination, 'total_items') ?? items.length };
  },

  async settings(signal?: AbortSignal): Promise<UserSettings> {
    const raw = asRecord(await request(ENDPOINTS.settings, { signal }), 'settings');
    return readSettings(asRecord(raw['settings'] ?? {}, 'settings.settings'));
  },

  async patchSettings(patch: Record<string, unknown>): Promise<UserSettings> {
    const raw = asRecord(await request(ENDPOINTS.settings, { method: 'PATCH', body: patch }), 'settings');
    return readSettings(asRecord(raw['settings'] ?? {}, 'settings.settings'));
  },

  async challenge(action: 'process_terminate' | 'system_shutdown' | 'system_restart', target: Record<string, unknown>): Promise<CommandChallenge> {
    const raw = asRecord(
      await request(ENDPOINTS.challenge, { method: 'POST', body: { action, target } }),
      'command challenge',
    );
    const token = text(raw, 'confirmation_token');
    if (!token) throw new ApiError('The agent did not return a confirmation token.', 'contract');
    const targetRaw = raw['target'];
    return {
      token,
      action: text(raw, 'action') ?? action,
      target: typeof targetRaw === 'object' && targetRaw !== null ? (targetRaw as Record<string, unknown>) : target,
      expiresAt: text(raw, 'expires_at_utc'),
      ttlSeconds: integer(raw, 'ttl_seconds') ?? 60,
      warning: text(raw, 'warning') ?? 'This action runs immediately on the host.',
    };
  },

  async terminateProcess(pid: number, body: Record<string, unknown>): Promise<void> {
    await request(`${ENDPOINTS.processes}/${pid}/terminate`, { method: 'POST', body, timeoutMs: 15000 });
  },

  async shutdown(body: Record<string, unknown>): Promise<void> {
    await request(ENDPOINTS.shutdown, { method: 'POST', body, timeoutMs: 15000 });
  },

  async restart(body: Record<string, unknown>): Promise<void> {
    await request(ENDPOINTS.restart, { method: 'POST', body, timeoutMs: 15000 });
  },
};

function readSession(raw: Record<string, unknown>): AuthSession {
  const token = text(raw, 'access_token');
  if (!token) throw new ApiError('The agent did not return an access token.', 'contract');
  const user = typeof raw['user'] === 'object' && raw['user'] !== null ? (raw['user'] as Record<string, unknown>) : {};
  return {
    accessToken: token,
    csrfToken: text(raw, 'csrf_token'),
    expiresAt: text(raw, 'expires_at_utc'),
    username: text(user, 'username'),
  };
}

function readSettings(raw: Record<string, unknown>): UserSettings {
  return {
    retentionDays: integer(raw, 'retention_days'),
    fastIntervalMs: integer(raw, 'fast_interval_ms'),
    processesIntervalMs: integer(raw, 'processes_interval_ms'),
    batteryIntervalMs: integer(raw, 'battery_interval_ms'),
    alertRules: typeof raw['alert_rules'] === 'object' && raw['alert_rules'] !== null
      ? (raw['alert_rules'] as Record<string, unknown>)
      : {},
  };
}

export function normalizeAlert(raw: unknown): AlertEntry | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const record = raw as Record<string, unknown>;
  const title = text(record, 'title', 'message');
  if (!title) return null;
  const severityRaw = text(record, 'severity', 'level');
  const stateRaw = text(record, 'state');
  const state = stateRaw === 'active' || stateRaw === 'acknowledged' || stateRaw === 'resolved' ? stateRaw : 'active';
  const value = record['current_value'];
  const threshold = record['threshold_value'];
  return {
    id: text(record, 'id') ?? `${title}-${text(record, 'triggered_at_utc') ?? ''}`,
    ruleId: text(record, 'rule_id'),
    severity: severityRaw === 'critical' ? 'critical' : severityRaw === 'warning' ? 'warning' : 'info',
    state,
    source: text(record, 'metric_name', 'source', 'rule_id') ?? 'agent',
    title,
    detail: text(record, 'explanation', 'detail', 'description'),
    metricName: text(record, 'metric_name'),
    currentValue: typeof value === 'number' ? value : null,
    thresholdValue: typeof threshold === 'number' ? threshold : null,
    unit: text(record, 'unit'),
    createdAt: text(record, 'triggered_at_utc', 'createdAt', 'timestamp_utc') ?? new Date().toISOString(),
    acknowledged: state !== 'active',
  };
}

function normalizeService(raw: unknown): ServiceEntry | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const record = raw as Record<string, unknown>;
  const name = text(record, 'name', 'id');
  if (!name) return null;
  const statusRaw = text(record, 'status', 'state');
  const status =
    statusRaw === 'running' || statusRaw === 'stopped' || statusRaw === 'paused' || statusRaw === 'starting'
      ? statusRaw
      : 'unknown';
  const startRaw = text(record, 'start_type', 'startType', 'startMode');
  const startType =
    startRaw === 'automatic' || startRaw === 'manual' || startRaw === 'disabled' || startRaw === 'boot' || startRaw === 'system'
      ? startRaw
      : 'unknown';
  return {
    name,
    displayName: text(record, 'display_name', 'displayName') ?? name,
    status,
    startType,
    pid: integer(record, 'pid'),
    account: text(record, 'username', 'account', 'user'),
    description: text(record, 'description'),
  };
}

function normalizeStartup(raw: unknown): StartupEntry | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const record = raw as Record<string, unknown>;
  const name = text(record, 'name');
  if (!name) return null;
  const scopeRaw = text(record, 'scope');
  return {
    id: text(record, 'id') ?? name,
    name,
    command: text(record, 'command', 'cmd'),
    location: text(record, 'executable_path', 'location', 'path'),
    publisher: text(record, 'publisher', 'company'),
    enabled: record['enabled'] !== false,
    scope: scopeRaw === 'user' || scopeRaw === 'machine' ? scopeRaw : 'unknown',
  };
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Unexpected error.';
}
