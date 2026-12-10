import { createServer, type Server, type ServerResponse } from 'node:http';

export const APP_NAME = '{{appName}}';

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

export function createAppServer(): Server {
  return createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');

    if (req.method === 'GET' && url.pathname === '/health') {
      sendJson(res, 200, { status: 'ok' });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/') {
      sendJson(res, 200, { name: APP_NAME, message: 'Hello from {{appTitle}}' });
      return;
    }

    sendJson(res, 404, { error: 'Not Found' });
  });
}
