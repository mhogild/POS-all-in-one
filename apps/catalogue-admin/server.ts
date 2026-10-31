/**
 * The admin HTTP server — item 3, build unit U-C5 (AC-19, AC-20, AC-21; D-163, D-167, D-168).
 *
 * BEHIND A MANAGER SIGN-IN since U-A6 (D-168's "until item 5 adds auth" is met). The older conditions
 * STAY as defence in depth: it binds to `LISTEN_HOST`, a literal `127.0.0.1` that no environment
 * variable, flag or config can change (only the port is configurable); it is never deployed or
 * tunnelled; and `guard()` runs first on every request (loopback Host only; same-origin Origin on
 * every write; no CORS headers, ever). CSRF rests on that exact-Origin check, not on the cookie
 * (cookies ignore ports, G-3). Weakening any of those, or serving beyond this machine, is an S-1 stop.
 *
 * Per request, in this order:
 *   1. `guard()` — 403 on a non-loopback Host, or on a write without a same-origin Origin.
 *   2. Static files, GET/HEAD only, by exact path from `static.ts`'s in-memory allow-list (the CSS).
 *   3. The sign-in surface: `GET /log-ind`, `POST /log-ind` (no session needed).
 *   4. AUTH: the session cookie. No session: a read gets 303 `/log-ind`, anything else 401, BEFORE the
 *      body is read and before routing (an unknown path reveals nothing). `POST /log-ud` ends the session.
 *   5. `ROUTES` by exact method + path (HEAD is served as GET without a body). 404 / 405 otherwise.
 *   6. POST: urlencoded body, 64 KiB cap (`forms.ts`).
 *   7. The handler. A write must answer with a redirect (303, Post/Redirect/Get), or, when the owner's
 *      input is refused, with the form re-rendered as a 400 page (U-C6); a read with a 200 page.
 *
 * Errors: a `CatalogueError` renders its Danish `messageDa` (404 for `NOT_FOUND`, else 400). Anything
 * else renders one generic Danish 500 page; the error goes to stderr, never to the page.
 * Every response, error pages included, goes through `send()`, which applies `SECURITY_HEADERS`.
 * A request Node's parser rejects never reaches `handle()`; the `clientError` handler answers it with
 * a minimal response carrying the same headers.
 *
 * UNREAD BODIES. When a response goes out while the request still has body bytes on the wire (a 403
 * from the guard, a 413 on a declared length, a 404/405/415 to a POST), `send()` adds
 * `Connection: close`, so Node ends the socket instead of reading and discarding an arbitrarily large
 * body to keep the connection alive.
 *
 * Not covered here, by Node's design: an HTTP/1.1 request with no `Host` is answered by Node itself
 * (`requireHostHeader`, default on) with a bare 400 before this code runs. That refusal carries none of
 * our headers, but also none of our content, and it is a refusal; it is deliberately left on.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';

import { CatalogueError } from '../../src/catalogue/index';
import { verifyEmployeePin } from '../../src/staff/index';
import { endAdminSession, expiredSessionCookie, readAdminCookie, resolveAdminSession, sessionCookie, startAdminSession } from './auth';
import { readForm } from './forms';
import { guard } from './guard';
import { SECURITY_HEADERS } from './headers';
import { html, layout, withOperatorBar, type SafeHtml } from './html';
import { activeManagers, displayName, lockEndText, signInPage } from './pages/sign-in';
import { ROUTES, type AdminDeps, type Route } from './routes';
import { staticFile } from './static';
import { T } from './text-da';

export type { AdminDeps } from './routes';

/** AC-19. A literal, never computed, never read from the environment. */
export const LISTEN_HOST = '127.0.0.1';

const HTML_TYPE = 'text/html; charset=utf-8';
const SIGN_IN_PATH = '/log-ind';
const SIGN_OUT_PATH = '/log-ud';
/** A sign-in body is two short fields; far below the 64 KiB form cap. */
const SIGN_IN_BODY_LIMIT = 1024;
/** Lower-case only (N-3, D-689): ids are minted by `randomUUID`; an upper-case spelling is a 400, not a lookup miss. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** SA-2: the PIN's public shape, checked before the core so a malformed request costs no scrypt, count or throttle slot. */
const PIN_SHAPE = /^[0-9]{4,6}$/;

/** The request still has body bytes to come: it declared a body (length > 0 or chunked) and it is not complete. */
function bodyPending(req: IncomingMessage): boolean {
  if (req.complete) return false;
  const length = req.headers['content-length'];
  return req.headers['transfer-encoding'] !== undefined || (length !== undefined && length !== '0');
}

function send(
  req: IncomingMessage,
  res: ServerResponse,
  status: number,
  headers: Readonly<Record<string, string>>,
  body: string,
): void {
  const close: Record<string, string> = bodyPending(req) ? { Connection: 'close' } : {};
  res.writeHead(status, { ...SECURITY_HEADERS, ...headers, ...close, 'Content-Length': String(Buffer.byteLength(body)) });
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

function sendError(
  req: IncomingMessage,
  res: ServerResponse,
  status: number,
  message?: string,
  extra: Readonly<Record<string, string>> = {},
): void {
  const text = message ?? MESSAGES[status] ?? MESSAGES[500]!;
  const body = layout('Fejl', html`<p class="error" role="alert">${text}</p>
<p><a href="/">Tilbage til kataloget</a></p>`);
  send(req, res, status, { 'Content-Type': HTML_TYPE, ...extra }, body.toString());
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
    sendError(req, res, verdict.status);
    return;
  }

  const { path, query } = splitUrl(req.url ?? '');
  const lookupMethod = method === 'HEAD' ? 'GET' : method;

  if (lookupMethod === 'GET') {
    const file = staticFile(path);
    if (file !== undefined) {
      send(req, res, 200, { 'Content-Type': file.contentType }, file.body);
      return;
    }
  }

  // The sign-in surface. A query string on the page is ignored entirely (no PIN in a URL, no `next=`).
  if (path === SIGN_IN_PATH && lookupMethod === 'GET') {
    send(req, res, 200, { 'Content-Type': HTML_TYPE }, (await signInPage(deps)).toString());
    return;
  }
  if (path === SIGN_IN_PATH && method === 'POST') {
    await handleSignIn(deps, req, res);
    return;
  }

  // AUTH. After the guard, before static-or-route dispatch, and before any body is read.
  const cookieHeader = req.headers.cookie;
  const operator = resolveAdminSession(deps.sessions, cookieHeader);
  if (path === SIGN_OUT_PATH && method === 'POST') {
    endAdminSession(deps.sessions, cookieHeader);
    send(req, res, 303, { Location: SIGN_IN_PATH, 'Set-Cookie': expiredSessionCookie(), 'Content-Type': HTML_TYPE }, '');
    return;
  }
  if (operator === undefined) {
    // A cookie that names no session (unknown, expired, duplicate, malformed) is cleared; the answer never says which.
    const clear: Record<string, string> = readAdminCookie(cookieHeader).kind === 'absent' ? {} : { 'Set-Cookie': expiredSessionCookie() };
    if (lookupMethod === 'GET') send(req, res, 303, { Location: SIGN_IN_PATH, 'Content-Type': HTML_TYPE, ...clear }, '');
    else sendError(req, res, 401, T.notSignedIn, clear);
    return;
  }

  const route = findRoute(lookupMethod, path);
  if (route === undefined) {
    const methods = ROUTES.filter((r) => r.path === path).map((r) => r.method);
    if (methods.length === 0) {
      sendError(req, res, 404);
    } else {
      const allow = [...new Set(methods.flatMap((m) => (m === 'GET' ? ['GET', 'HEAD'] : [m])))].join(', ');
      sendError(req, res, 405, undefined, { Allow: allow });
    }
    return;
  }

  let form: URLSearchParams | null = null;
  if (route.method === 'POST') {
    const parsed = await readForm(req);
    if (!parsed.ok) {
      sendError(req, res, parsed.status);
      return;
    }
    form = parsed.form;
  }

  const result = await route.handler({ deps, query, form, operator: { employeeId: operator.employeeId, displayName: operator.displayName } });
  const withBar = (body: SafeHtml): string => withOperatorBar(body, operator.displayName).toString();
  if (route.kind === 'write') {
    if (result.type === 'redirect') {
      send(req, res, 303, { Location: result.location, 'Content-Type': HTML_TYPE }, '');
    } else if (result.status === 400) {
      // A refused write (U-C6): the form again, with the owner's input and the Danish error next to
      // the field. Nothing was saved by the refused step, so there is nothing to redirect to.
      send(req, res, 400, { 'Content-Type': HTML_TYPE }, withBar(result.body));
    } else {
      throw new Error(`write route ${route.path} must redirect (PRG) or refuse with 400`);
    }
  } else {
    if (result.type !== 'page' || result.status === 400) throw new Error(`read route ${route.path} must render a 200 page`);
    send(req, res, 200, { 'Content-Type': HTML_TYPE }, withBar(result.body));
  }
}

/**
 * `POST /log-ind` (PLAN §3.2, §8 SA-2/SA-3). Strict body -> the employee must be an active manager (else the
 * generic 401 WITHOUT a PIN check: no scrypt, no count) -> `verifyEmployeePin` with `registerId: null` ->
 * re-read active + manager -> rotate (end any session the request's cookie names) and mint. One text for wrong,
 * unknown, non-manager and deactivated. Nothing here logs or echoes the PIN, the employee id or the token.
 *
 * NOT JOURNALLED, UNDER A BINDING CONDITION (PLAN-AUTH-UNITS §8 SA-4, D-596): a successful sign-in and
 * `POST /log-ud` write no `staff.signed_in`/`signed_out` event ONLY because this admin runs on its own throwaway
 * in-memory database, which dies with the process. Pointing the admin at a shared or persistent database (itself
 * a new S-1 under D-168) must first journal admin sign-in/out and give register-less events a SAF-T home
 * (`src/export/assemble.ts` NO_REGISTER), or say in writing why not. Locks caused here ARE journalled by the core.
 */
async function handleSignIn(deps: AdminDeps, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const parsed = await readForm(req, SIGN_IN_BODY_LIMIT);
  if (!parsed.ok) {
    sendError(req, res, parsed.status);
    return;
  }
  const { form } = parsed;
  const ids = form.getAll('employeeId');
  const pins = form.getAll('pin');
  const employeeId = ids[0];
  const pin = pins[0];
  if (
    [...form.keys()].length !== 2 ||
    ids.length !== 1 ||
    pins.length !== 1 ||
    employeeId === undefined ||
    pin === undefined ||
    !UUID.test(employeeId) ||
    !PIN_SHAPE.test(pin)
  ) {
    sendError(req, res, 400);
    return;
  }

  const refuse = async (status: 401 | 423 | 429, notice: string, extra: Record<string, string> = {}): Promise<void> => {
    send(req, res, status, { 'Content-Type': HTML_TYPE, ...extra }, (await signInPage(deps, notice)).toString());
  };

  const manager = (await activeManagers(deps)).find((m) => m.id === employeeId);
  if (manager === undefined) {
    await refuse(401, T.signInRefused);
    return;
  }
  const result = await verifyEmployeePin(deps.db, { companyId: deps.companyId, employeeId: manager.id, pin, registerId: null, pepper: deps.pepper });
  if (!result.ok) {
    if (result.reason === 'locked') await refuse(423, T.signInLocked(lockEndText(result.lockedUntil)));
    else if (result.reason === 'throttled') {
      const seconds = Math.max(1, Math.ceil(result.retryAfterMs / 1000));
      await refuse(429, T.signInThrottled(seconds), { 'Retry-After': String(seconds) });
    } else await refuse(401, T.signInRefused);
    return;
  }
  const still = (await activeManagers(deps)).find((m) => m.id === manager.id);
  if (still === undefined) {
    await refuse(401, T.signInRefused);
    return;
  }
  endAdminSession(deps.sessions, req.headers.cookie);
  const token = startAdminSession(deps.sessions, { companyId: deps.companyId, employeeId: still.id, displayName: displayName(still) });
  send(req, res, 303, { Location: '/', 'Set-Cookie': sessionCookie(token), 'Content-Type': HTML_TYPE }, '');
}

function onError(req: IncomingMessage, res: ServerResponse, error: unknown): void {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  if (error instanceof CatalogueError) {
    sendError(req, res, error.code === 'NOT_FOUND' ? 404 : 400, error.messageDa);
    return;
  }
  // The class name only (D-436): a sign-in route sits behind this handler, and an error object can hold a PIN or a token.
  console.error('catalogue-admin: unhandled error', error instanceof Error ? error.constructor.name : typeof error);
  sendError(req, res, 500);
}

/** The status line for a request Node's parser refused. */
function clientErrorStatus(code: string | undefined): string {
  if (code === 'HPE_HEADER_OVERFLOW') return '431 Request Header Fields Too Large';
  if (code === 'ERR_HTTP_REQUEST_TIMEOUT') return '408 Request Timeout';
  return '400 Bad Request';
}

/**
 * A request Node could not parse (malformed request line, bad header, oversized headers, timeout):
 * one minimal response with the four security headers and `Connection: close`, then the socket goes.
 * A reset or unwritable socket is simply destroyed, and so is a socket with a response already in
 * flight (an earlier pipelined request still being answered): writing a raw 400 there would splice
 * bytes into the middle of that response. This mirrors Node's own default handler.
 */
function onClientError(error: Error & { code?: string }, socket: Duplex): void {
  const inFlight = (socket as Duplex & { _httpMessage?: unknown })._httpMessage;
  if (error.code === 'ECONNRESET' || !socket.writable || (inFlight !== undefined && inFlight !== null)) {
    socket.destroy();
    return;
  }
  const lines = [
    `HTTP/1.1 ${clientErrorStatus(error.code)}`,
    ...Object.entries(SECURITY_HEADERS).map(([name, value]) => `${name}: ${value}`),
    'Content-Length: 0',
    'Connection: close',
    '',
    '',
  ];
  socket.end(lines.join('\r\n'), () => socket.destroy());
}

export function createAdminServer(deps: AdminDeps): Server {
  const server = createServer((req, res) => {
    handle(deps, req, res).catch((error: unknown) => onError(req, res, error));
  });
  server.on('clientError', onClientError);
  return server;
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
