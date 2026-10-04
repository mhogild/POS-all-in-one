/**
 * The admin HTTP server — item 3, build unit U-C5 (AC-19, AC-20, AC-21; D-163, D-167, D-168).
 *
 * UNAUTHENTICATED, AND ONLY ACCEPTABLE BECAUSE (D-168): it binds to `LISTEN_HOST`, a literal
 * `127.0.0.1` that no environment variable, flag or config can change (only the port is
 * configurable); it is never deployed or tunnelled; and `guard()` runs first on every request
 * (loopback Host only; same-origin Origin on every write; no CORS headers, ever). Weakening any of
 * those makes catalogue writes reachable beyond this machine, which is an S-1 stop.
 *
 * Per request, in this order:
 *   1. `guard()` — 403 on a non-loopback Host, or on a write without a same-origin Origin.
 *   2. Static files, GET/HEAD only, by exact path from `static.ts`'s in-memory allow-list.
 *   3. `ROUTES` by exact method + path (HEAD is served as GET without a body). 404 / 405 otherwise.
 *   4. POST: urlencoded body, 64 KiB cap (`forms.ts`).
 *   5. The handler. A write must answer with a redirect (303, Post/Redirect/Get); a read with a page.
 *
 * Errors: a `CatalogueError` renders its Danish `messageDa` (404 for `NOT_FOUND`, else 400). Anything
 * else renders one generic Danish 500 page; the error goes to stderr, never to the page.
 * Every response, error pages included, goes through `send()`, which applies `SECURITY_HEADERS`.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

import { CatalogueError } from '../../src/catalogue/index';
import { readForm } from './forms';
import { guard } from './guard';
import { SECURITY_HEADERS } from './headers';
import { html, layout } from './html';
import { ROUTES, type AdminDeps, type Route } from './routes';
import { staticFile } from './static';

export type { AdminDeps } from './routes';

/** AC-19. A literal, never computed, never read from the environment. */
export const LISTEN_HOST = '127.0.0.1';

const HTML_TYPE = 'text/html; charset=utf-8';

function send(res: ServerResponse, status: number, headers: Readonly<Record<string, string>>, body: string): void {
  res.writeHead(status, { ...SECURITY_HEADERS, ...headers, 'Content-Length': String(Buffer.byteLength(body)) });
  res.end(body);
}

const MESSAGES: Readonly<Record<number, string>> = {
  400: 'Forespørgslen kunne ikke læses.',
  403: 'Adgang nægtet.',
  404: 'Siden findes ikke.',
  405: 'Den handling er ikke tilladt her.',
  413: 'Formularen er for stor.',
  415: 'Formularen har et format, der ikke understøttes.',
  500: 'Der skete en fejl. Prøv igen.',
};

function sendError(res: ServerResponse, status: number, message?: string, extra: Readonly<Record<string, string>> = {}): void {
  const text = message ?? MESSAGES[status] ?? MESSAGES[500]!;
  const body = layout('Fejl', html`<p class="error" role="alert">${text}</p>
<p><a href="/">Tilbage til kataloget</a></p>`);
  send(res, status, { 'Content-Type': HTML_TYPE, ...extra }, body.toString());
}

function splitUrl(rawUrl: string): { path: string; query: URLSearchParams } {
  const q = rawUrl.indexOf('?');
  return q === -1
    ? { path: rawUrl, query: new URLSearchParams() }
    : { path: rawUrl.slice(0, q), query: new URLSearchParams(rawUrl.slice(q + 1)) };
}

function findRoute(method: string, path: string): Route | undefined {
  return ROUTES.find((r) => r.method === method && r.path === path);
}

async function handle(deps: AdminDeps, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const method = req.method ?? '';
  const verdict = guard({
    method,
    host: req.headers.host,
    origin: req.headers.origin,
    port: req.socket.localPort ?? 0,
  });
  if (!verdict.ok) {
    sendError(res, verdict.status);
    return;
  }

  const { path, query } = splitUrl(req.url ?? '');
  const lookupMethod = method === 'HEAD' ? 'GET' : method;

  if (lookupMethod === 'GET') {
    const file = staticFile(path);
    if (file !== undefined) {
      send(res, 200, { 'Content-Type': file.contentType }, file.body);
      return;
    }
  }

  const route = findRoute(lookupMethod, path);
  if (route === undefined) {
    const methods = ROUTES.filter((r) => r.path === path).map((r) => r.method);
    if (methods.length === 0) {
      sendError(res, 404);
    } else {
      const allow = [...new Set(methods.flatMap((m) => (m === 'GET' ? ['GET', 'HEAD'] : [m])))].join(', ');
      sendError(res, 405, undefined, { Allow: allow });
    }
    return;
  }

  let form: URLSearchParams | null = null;
  if (route.method === 'POST') {
    const parsed = await readForm(req);
    if (!parsed.ok) {
      sendError(res, parsed.status);
      return;
    }
    form = parsed.form;
  }

  const result = await route.handler({ deps, query, form });
  if (route.kind === 'write') {
    if (result.type !== 'redirect') throw new Error(`write route ${route.path} must redirect (PRG)`);
    send(res, 303, { Location: result.location, 'Content-Type': HTML_TYPE }, '');
  } else {
    if (result.type !== 'page') throw new Error(`read route ${route.path} must render a page`);
    send(res, 200, { 'Content-Type': HTML_TYPE }, result.body.toString());
  }
}

function onError(res: ServerResponse, error: unknown): void {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  if (error instanceof CatalogueError) {
    sendError(res, error.code === 'NOT_FOUND' ? 404 : 400, error.messageDa);
    return;
  }
  console.error('catalogue-admin: unhandled error', error);
  sendError(res, 500);
}

export function createAdminServer(deps: AdminDeps): Server {
  return createServer((req, res) => {
    handle(deps, req, res).catch((error: unknown) => onError(res, error));
  });
}

/** Listens on `LISTEN_HOST` and nothing else. `port` 0 asks the OS for a free port (tests). */
export function listen(server: Server, port: number): Promise<{ port: number }> {
  return new Promise((resolve, reject) => {
    const fail = (error: Error): void => reject(error);
    server.once('error', fail);
    server.listen(port, LISTEN_HOST, () => {
      server.off('error', fail);
      const address = server.address();
      if (address === null || typeof address === 'string' || address.address !== LISTEN_HOST) {
        server.close();
        reject(new Error(`catalogue-admin: expected to be bound to ${LISTEN_HOST}, got ${JSON.stringify(address)}`));
        return;
      }
      resolve({ port: address.port });
    });
  });
}
