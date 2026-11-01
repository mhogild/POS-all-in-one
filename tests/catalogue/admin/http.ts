/**
 * Raw HTTP for the admin tests — item 3, build unit U-C5. Not a test file.
 *
 * `node:http` rather than `fetch`, because the tests must FORGE what a browser would never let a page
 * set: a hostile `Host`, a missing `Host`, an `Origin` of `null`, a body bigger than declared limits.
 */
import { request as httpRequest, type IncomingHttpHeaders } from 'node:http';
import { createConnection } from 'node:net';
import { expect } from 'vitest';

import { bootAdmin, ADMIN_DEV_EMP_ID, type AdminInstance, type BootOptions } from '../../../apps/catalogue-admin/boot';
import { ADMIN_SESSION_COOKIE } from '../../../apps/catalogue-admin/auth';
import { SECURITY_HEADERS } from '../../../apps/catalogue-admin/headers';

/** The fixture manager PIN of every test admin: synthetic, six digits, passes the policy. */
export const TEST_MANAGER_PIN = '830516';

/** A signed-in session cookie per admin port (U-A6): `send` attaches it unless the request is `anonymous`. */
const SESSION_COOKIES = new Map<number, string>();

/** The `name=value` session cookie of a `bootSignedIn` admin, for hand-written raw requests. */
export const sessionCookieOf = (port: number): string => SESSION_COOKIES.get(port) ?? '';

export async function managerId(admin: AdminInstance): Promise<string> {
  const rows = await admin.db.query<{ id: string }>('SELECT id FROM employee WHERE company_id = $1 AND emp_id = $2', [admin.companyId, ADMIN_DEV_EMP_ID]);
  return rows[0]!.id;
}

/** The `name=value` of the session cookie in a `Set-Cookie` header. */
export function cookiePair(setCookie: string | string[] | undefined): string {
  const text = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  return (text ?? '').split(';')[0]!;
}

/**
 * Boots a test admin (fixture PIN) and, unless `signIn: false`, signs in through the real `POST /log-ind`,
 * so every later `send`/`post` on its port carries the session cookie. `close()` forgets it.
 */
export async function bootSignedIn(opts: Partial<BootOptions> & { readonly signIn?: boolean } = {}): Promise<AdminInstance> {
  const { signIn = true, ...boot } = opts;
  const admin = await bootAdmin(0, { obtainPin: async () => ({ pin: TEST_MANAGER_PIN, confirmation: TEST_MANAGER_PIN }), ...boot });
  if (signIn) {
    const res = await post(admin.port, '/log-ind', { employeeId: await managerId(admin), pin: TEST_MANAGER_PIN }, undefined, true);
    if (res.status !== 303) throw new Error(`test sign-in failed: ${res.status}`);
    const pair = cookiePair(res.headers['set-cookie']);
    if (!pair.startsWith(`${ADMIN_SESSION_COOKIE}=`)) throw new Error('test sign-in set no cookie');
    SESSION_COOKIES.set(admin.port, pair);
  }
  const close = admin.close.bind(admin);
  return {
    ...admin,
    close: async () => {
      SESSION_COOKIES.delete(admin.port);
      await close();
    },
  };
}

export interface RawResponse {
  readonly status: number;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
}

export interface RawRequest {
  readonly port: number;
  readonly method?: string;
  readonly path?: string;
  /** `null` sends NO Host header at all; omitted sends `127.0.0.1:<port>`. */
  readonly host?: string | null;
  readonly origin?: string;
  readonly contentType?: string;
  readonly body?: string | Buffer;
  /** Send the body as chunked transfer, without a Content-Length. */
  readonly chunked?: boolean;
  readonly headers?: Readonly<Record<string, string>>;
  /** Do not attach the port's test session cookie (U-A6): the request is made by nobody. */
  readonly anonymous?: boolean;
}

export function send(req: RawRequest): Promise<RawResponse> {
  const headers: Record<string, string> = { ...req.headers };
  const session = SESSION_COOKIES.get(req.port);
  if (req.anonymous !== true && session !== undefined && !Object.keys(headers).some((k) => k.toLowerCase() === 'cookie')) headers['Cookie'] = session;
  if (req.host !== null) headers['Host'] = req.host ?? `127.0.0.1:${req.port}`;
  if (req.origin !== undefined) headers['Origin'] = req.origin;
  if (req.contentType !== undefined) headers['Content-Type'] = req.contentType;
  if (req.body !== undefined && req.chunked !== true) headers['Content-Length'] = String(Buffer.byteLength(req.body));
  return new Promise((resolve, reject) => {
    const r = httpRequest(
      {
        host: '127.0.0.1',
        port: req.port,
        method: req.method ?? 'GET',
        path: req.path ?? '/',
        headers,
        setHost: false,
        agent: false,
      },
      (res) => {
        responded = true;
        const chunks: Buffer[] = [];
        const done = (): void => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') });
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', done);
        // A reset after the response began: resolve with what arrived (a no-op after 'end').
        res.on('close', done);
        res.on('error', () => undefined);
      },
    );
    // A server that refuses a large body may close the socket while we are still writing it. Once a
    // response has arrived, a write-side EPIPE/ECONNRESET is that close, not a test failure.
    let responded = false;
    r.on('error', (error: Error & { code?: string }) => {
      if (responded && (error.code === 'EPIPE' || error.code === 'ECONNRESET')) return;
      reject(error);
    });
    if (req.body !== undefined) r.write(req.body);
    r.end();
  });
}

export interface RawSocketResult extends RawResponse {
  /** The server closed the connection within the timeout. */
  readonly closed: boolean;
  /** Milliseconds from connect to close (or to the timeout). */
  readonly elapsedMs: number;
}

/**
 * Writes `text` verbatim on a raw TCP socket and collects everything until the SERVER closes the
 * connection or `timeoutMs` passes. For requests `node:http` will not send: HTTP/1.0 without Host, a
 * malformed request line, a huge declared Content-Length with a few bytes of body.
 */
export function rawSocket(port: number, text: string, timeoutMs = 2000): Promise<RawSocketResult> {
  return new Promise((resolve) => {
    const started = Date.now();
    const chunks: Buffer[] = [];
    const socket = createConnection({ host: '127.0.0.1', port });
    let done = false;
    const finish = (closed: boolean): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      socket.destroy();
      const raw = Buffer.concat(chunks).toString('utf8');
      const split = raw.indexOf('\r\n\r\n');
      const head = split === -1 ? raw : raw.slice(0, split);
      const [statusLine = '', ...headerLines] = head.split('\r\n');
      const headers: IncomingHttpHeaders = {};
      for (const line of headerLines) {
        const colon = line.indexOf(':');
        if (colon > 0) headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
      }
      resolve({
        status: Number(/^HTTP\/1\.[01] (\d{3})/.exec(statusLine)?.[1] ?? 0),
        headers,
        body: split === -1 ? '' : raw.slice(split + 4),
        closed,
        elapsedMs: Date.now() - started,
      });
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    socket.on('data', (c: Buffer) => chunks.push(c));
    socket.on('end', () => finish(true));
    socket.on('close', () => finish(true));
    socket.on('error', () => finish(true));
    socket.write(text);
  });
}

/** A form POST from the admin's own origin. */
export function post(port: number, path: string, form: Readonly<Record<string, string>>, host = `127.0.0.1:${port}`, anonymous = false): Promise<RawResponse> {
  return send({
    anonymous,
    port,
    method: 'POST',
    path,
    host,
    origin: `http://${host}`,
    contentType: 'application/x-www-form-urlencoded',
    body: new URLSearchParams(form).toString(),
  });
}

/** AC-20: the four security headers on this response, and no `Access-Control-*` header. */
export function expectHardened(res: RawResponse): void {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    expect(res.headers[name.toLowerCase()], `${name} on a ${res.status}`).toBe(value);
  }
  expect(Object.keys(res.headers).filter((h) => h.toLowerCase().startsWith('access-control-')), `CORS on a ${res.status}`).toEqual([]);
}
