import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { ALERT_LIST, CAPABILITIES, PROCESS_LIST, SNAPSHOT, SYSTEM_INFO } from '../tests/fixtures/agent';

export type StubMode = 'live' | 'unauthorized';

export interface StubAgent {
  port: number;
  close: () => Promise<void>;
}

const ORIGIN = 'http://127.0.0.1:5173';

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
  });
  res.end(text);
}

function cors(res: ServerResponse): void {
  res.setHeader('Access-Control-Allow-Origin', ORIGIN);
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-CSRF-Token');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
}

/** A tiny stand-in for the agent, so browser tests need no credentials. */
export async function startStubAgent(port: number, mode: StubMode): Promise<StubAgent> {
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    cors(res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    if (mode === 'unauthorized') {
      sendJson(res, 401, {
        error: { code: 'AUTH_REQUIRED', message: 'Valid authentication credentials are required.' },
      });
      return;
    }

    const path = new URL(req.url ?? '/', `http://127.0.0.1:${port}`).pathname;
    switch (path) {
      case '/api/v1/metrics':
        return sendJson(res, 200, SNAPSHOT);
      case '/api/v1/system':
        return sendJson(res, 200, SYSTEM_INFO);
      case '/api/v1/processes':
        return sendJson(res, 200, PROCESS_LIST);
      case '/api/v1/alerts':
        return sendJson(res, 200, ALERT_LIST);
      case '/api/v1/capabilities':
        return sendJson(res, 200, CAPABILITIES);
      case '/api/v1/auth/status':
        return sendJson(res, 200, { initialized: true, authenticated: true, setup_allowed: false, username: 'stub' });
      case '/api/v1/health':
        return sendJson(res, 200, {
          status: 'ok',
          api_version: '1.0.0',
          collectors_ready: true,
          auth_initialized: true,
        });
      default:
        return sendJson(res, 404, { error: { code: 'NOT_FOUND', message: `No stub route for ${path}.` } });
    }
  });

  const sockets = new WebSocketServer({ server, path: '/ws/v1/telemetry' });
  sockets.on('connection', (socket: WebSocket) => {
    if (mode === 'unauthorized') {
      socket.close(4401, 'Authentication required');
      return;
    }
    const send = () => {
      if (socket.readyState === 1) {
        socket.send(JSON.stringify({ type: 'snapshot', payload: SNAPSHOT }));
      }
    };
    send();
    const timer = setInterval(send, 1000);
    socket.on('close', () => clearInterval(timer));
    socket.on('error', () => clearInterval(timer));
  });

  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));

  return {
    port,
    close: async () => {
      for (const client of sockets.clients) client.terminate();
      await new Promise<void>((resolve) => sockets.close(() => resolve()));
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
