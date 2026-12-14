import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, configureClient } from '../src/lib/api/client';
import { TelemetrySocket, type LinkStatus } from '../src/lib/realtime/socket';

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('unauthenticated REST responses', () => {
  beforeEach(() => {
    configureClient({ baseUrl: 'http://127.0.0.1:9999', token: null });
  });

  it('maps a 401 from the agent to the auth error kind', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(
        { error: { code: 'AUTH_REQUIRED', message: 'Valid authentication credentials are required.' } },
        401,
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const error = await api.health().catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      kind: 'auth',
      status: 401,
      code: 'AUTH_REQUIRED',
      message: 'Valid authentication credentials are required.',
    });
    const headers = fetchMock.mock.calls[0][1]?.headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
  });

  it('maps an uninitialized account (403 AUTH_NOT_INITIALIZED) to auth too', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(
          { error: { code: 'AUTH_NOT_INITIALIZED', message: 'Initial account setup has not been completed yet.' } },
          403,
        ),
      ),
    );

    const error = await api.health().catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ kind: 'auth', status: 403, code: 'AUTH_NOT_INITIALIZED' });
  });

  it('sends the bearer token when one is configured', async () => {
    configureClient({ baseUrl: 'http://127.0.0.1:9999', token: 'secret-token' });
    const fetchMock = vi.fn(async () =>
      jsonResponse({ status: 'ok', api_version: '1.0.0', collectors_ready: true }, 200),
    );
    vi.stubGlobal('fetch', fetchMock);

    await api.health();

    const headers = fetchMock.mock.calls[0][1]?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer secret-token');
  });
});

class FakeWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static instances: FakeWebSocket[] = [];

  readyState = FakeWebSocket.CONNECTING;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: ((event: { code: number; reason: string }) => void) | null = null;

  constructor(readonly url: string) {
    FakeWebSocket.instances.push(this);
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.readyState = FakeWebSocket.CLOSED;
  }
}

function makeSocket(): { socket: TelemetrySocket; statuses: LinkStatus[]; details: Array<string | null> } {
  const statuses: LinkStatus[] = [];
  const details: Array<string | null> = [];
  const socket = new TelemetrySocket(
    {
      baseUrl: 'http://127.0.0.1:8765',
      path: '/ws/v1/telemetry',
      token: 'secret-token',
      staleAfterMs: 60000,
      paused: false,
    },
    {
      onStatus: (status, detail) => {
        statuses.push(status);
        details.push(detail);
      },
      onSnapshot: () => {},
      onAlert: () => {},
      onFrameReceived: () => {},
    },
  );
  return { socket, statuses, details };
}

describe('unauthenticated WebSocket state', () => {
  beforeEach(() => {
    FakeWebSocket.instances = [];
    vi.stubGlobal('WebSocket', FakeWebSocket);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends the token in the first frame, not the URL, and reports 4401 as unauthorized', () => {
    const { socket, statuses } = makeSocket();
    socket.start();

    const link = FakeWebSocket.instances[0];
    expect(link.url).not.toContain('secret-token');
    link.readyState = FakeWebSocket.OPEN;
    link.onopen?.();

    const authFrame = JSON.parse(link.sent[0]) as { type: string; token: string };
    expect(authFrame).toEqual({ type: 'auth', token: 'secret-token' });
    expect(statuses.at(-1)).toBe('live');

    link.onclose?.({ code: 4401, reason: 'Authentication required' });

    expect(statuses.at(-1)).toBe('unauthorized');
    expect(statuses).not.toContain('disconnected');
    socket.dispose();
  });

  it('stops retrying after an auth error frame', () => {
    const { socket, statuses, details } = makeSocket();
    socket.start();

    const link = FakeWebSocket.instances[0];
    link.readyState = FakeWebSocket.OPEN;
    link.onopen?.();
    link.onmessage?.({ data: JSON.stringify({ type: 'error', code: 'AUTH_REQUIRED', message: 'Token expired.' }) });

    expect(statuses.at(-1)).toBe('unauthorized');
    expect(details.at(-1)).toBe('Token expired.');
    expect(FakeWebSocket.instances).toHaveLength(1);
    socket.dispose();
  });
});
