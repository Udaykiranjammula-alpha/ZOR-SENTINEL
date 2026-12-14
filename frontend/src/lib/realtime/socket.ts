/**
 * TelemetrySocket — one resilient WebSocket per tab.
 *
 * Responsibilities:
 *  - connect to the configured agent and authenticate with the first frame
 *    (browsers cannot set an Authorization header on a WebSocket handshake);
 *  - exponential backoff with jitter, never a tight loop;
 *  - treat silence longer than the stale threshold as "stale" (data is shown
 *    with an age, not silently frozen as if it were live);
 *  - stop retrying on an authentication failure so a bad token cannot hammer
 *    the agent;
 *  - never render: it only calls listeners, so navigation does not reconnect.
 */

import { normalizeSnapshot, ContractError } from '../api/normalize';
import { normalizeAlert, websocketUrl } from '../api/client';
import type { AlertEntry, TelemetrySnapshot } from '../api/types';

export type LinkStatus = 'idle' | 'connecting' | 'live' | 'stale' | 'disconnected' | 'unauthorized';

export interface SocketConfig {
  baseUrl: string;
  path: string;
  token: string | null;
  staleAfterMs: number;
  paused: boolean;
}

export interface SocketHandlers {
  onStatus: (status: LinkStatus, detail: string | null) => void;
  onSnapshot: (snapshot: TelemetrySnapshot) => void;
  onAlert: (alert: AlertEntry) => void;
  onFrameReceived: () => void;
}

const MIN_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 15000;

export class TelemetrySocket {
  private socket: WebSocket | null = null;
  private handlers: SocketHandlers;
  private config: SocketConfig;
  private attempt = 0;
  private reconnectTimer: number | null = null;
  private staleTimer: number | null = null;
  private lastFrameAt = 0;
  private disposed = false;
  private manuallyClosed = false;

  constructor(config: SocketConfig, handlers: SocketHandlers) {
    this.config = config;
    this.handlers = handlers;
  }

  get url(): string {
    return websocketUrl(this.config.baseUrl, this.config.path);
  }

  start(): void {
    this.disposed = false;
    this.manuallyClosed = false;
    this.connect();
  }

  stop(): void {
    this.manuallyClosed = true;
    this.clearTimers();
    this.socket?.close(1000, 'client closed');
    this.socket = null;
    this.emit('idle', null);
  }

  updateConfig(patch: Partial<SocketConfig>): void {
    const next = { ...this.config, ...patch };
    const reconnectRequired =
      next.baseUrl !== this.config.baseUrl || next.path !== this.config.path || next.token !== this.config.token;
    this.config = next;
    if (reconnectRequired && !this.disposed) {
      this.attempt = 0;
      this.teardown();
      this.connect();
    } else if (next.paused) {
      this.clearStaleTimer();
    } else if (this.lastFrameAt > 0) {
      this.armStaleTimer();
    }
  }

  private connect(): void {
    if (this.disposed || this.manuallyClosed) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.emit('disconnected', 'This computer is offline.');
      return;
    }
    this.teardown();
    this.emit(this.attempt === 0 ? 'connecting' : 'disconnected', null);

    let socket: WebSocket;
    try {
      socket = new WebSocket(this.url);
    } catch {
      this.scheduleReconnect('The agent address is not a valid WebSocket URL.');
      return;
    }
    this.socket = socket;

    socket.onopen = () => {
      this.attempt = 0;
      this.lastFrameAt = Date.now();
      // Authenticate first, then subscribe. The agent accepts a bearer token
      // only as a first-frame auth message or a one-time ticket.
      if (this.config.token) {
        this.send({ type: 'auth', token: this.config.token });
      }
      this.send({ type: 'subscribe', channels: ['telemetry', 'alerts'] });
      this.emit('live', null);
      this.armStaleTimer();
    };

    socket.onmessage = (event) => {
      this.lastFrameAt = Date.now();
      this.handlers.onFrameReceived();
      if (this.config.paused) this.clearStaleTimer();
      else this.armStaleTimer();
      if (typeof event.data !== 'string') return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(event.data);
      } catch {
        return;
      }
      this.dispatch(parsed);
    };

    socket.onerror = () => {
      // The close handler reports the actionable status.
    };

    socket.onclose = (event) => {
      this.socket = null;
      this.clearStaleTimer();
      if (this.manuallyClosed || this.disposed) return;
      if (event.code === 4401 || event.code === 4403 || event.code === 1008) {
        this.emit('unauthorized', event.reason || 'The agent rejected the access token.');
        return;
      }
      this.scheduleReconnect(event.reason || null);
    };
  }

  private dispatch(raw: unknown): void {
    if (typeof raw !== 'object' || raw === null) return;
    const record = raw as Record<string, unknown>;
    const type = record['type'];
    try {
      if (type === 'alert') {
        const source = record['alert'] ?? record['payload'] ?? record['data'] ?? record;
        const alert = normalizeAlert(source);
        if (alert) this.handlers.onAlert(alert);
        return;
      }
      if (type === 'snapshot' || type === 'telemetry' || type === 'update' || type === undefined) {
        const payload = record['payload'] ?? record['data'] ?? record;
        this.handlers.onSnapshot(normalizeSnapshot(payload));
        return;
      }
      if (type === 'error') {
        const code = record['code'];
        if (code === 'AUTH_REQUIRED') {
          this.emit('unauthorized', typeof record['message'] === 'string' ? record['message'] : 'Authentication required.');
        }
      }
      // welcome, heartbeat and pong only refresh liveness, which the message
      // handler already did before dispatch.
    } catch (error) {
      if (error instanceof ContractError && this.attempt === 0) {
        this.emit('stale', `Unexpected data: ${error.message}`);
      }
    }
  }

  private send(message: unknown): void {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(message));
    }
  }

  private scheduleReconnect(reason: string | null): void {
    this.attempt += 1;
    const backoff = Math.min(MAX_BACKOFF_MS, MIN_BACKOFF_MS * 2 ** (this.attempt - 1));
    const jitter = backoff * (0.2 * Math.random());
    this.emit('disconnected', reason ?? `Reconnecting in ${Math.round((backoff + jitter) / 1000)} s.`);
    this.reconnectTimer = window.setTimeout(() => this.connect(), backoff + jitter);
  }

  private armStaleTimer(): void {
    this.clearStaleTimer();
    this.staleTimer = window.setTimeout(() => {
      if (this.socket?.readyState === WebSocket.OPEN) {
        this.emit('stale', 'No new readings. The agent may be busy or the sensor poll stalled.');
      }
    }, this.config.staleAfterMs);
  }

  private clearStaleTimer(): void {
    if (this.staleTimer !== null) window.clearTimeout(this.staleTimer);
    this.staleTimer = null;
  }

  private teardown(): void {
    this.clearTimers();
    if (this.socket) {
      this.socket.onopen = null;
      this.socket.onmessage = null;
      this.socket.onerror = null;
      this.socket.onclose = null;
      this.socket.close();
      this.socket = null;
    }
  }

  private clearTimers(): void {
    this.clearStaleTimer();
    if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
  }

  private emit(status: LinkStatus, detail: string | null): void {
    this.handlers.onStatus(status, detail);
  }

  dispose(): void {
    this.disposed = true;
    this.manuallyClosed = true;
    this.teardown();
  }
}
