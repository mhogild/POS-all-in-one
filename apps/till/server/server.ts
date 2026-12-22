/**
 * The till's local HTTP server — item 4, U-K5b. ⛔ S-1 surface: the first place sale writes are
 * reachable over HTTP. Approved by the human ONLY under the S-1-A conditions (D-421, D-168):
 *
 *   * it binds `LISTEN_HOST`, a literal `127.0.0.1` that no variable, flag or config can change (only
 *     the port can), and `listen` asserts the bound address;
 *   * `guard()` — IMPORTED from the catalogue admin, never copied (D-417) — runs first on every request:
 *     a loopback `Host` only, and a same-origin `Origin` on every write;
 *   * `SECURITY_HEADERS` (strict CSP, nosniff, same-origin referrer, no CORS ever) on every response;
 *   * the route table is the sale endpoints, the kitchen screen's two routes (U-K3), the five open-order routes of U-T9 (6-A = A, D-1128), plus U-A7b's session routes plus, since U-A4b (D-1128), the ONE
 *     reviewed correction route `POST /api/corrections` — still no void, discount or other post-sale route
 *     (D-107 as narrowed by PLAN-U-A4B);
 *   * the data is `bootTill()`'s in-memory PGlite and its throwaway in-memory dev key (U-K5a, 1–9);
 *   * it is never deployed or tunnelled. Widening ANY of this (LAN, another address, a stored DB) is a
 *     new S-1 question for the human, not a change to make here.
 *
 * Per request, in order (PLAN-AUTH-UNITS §8 SA-5 (1), frozen): guard (403) → static file or route (404/405) →
 * BEARER RESOLVE (401 `NOT_SIGNED_IN`, for every route except tiles and sign-in) → for a POST: `Content-Type:
 * application/json` (415), an `Idempotency-Key` (400; NOT for `/api/session/*`), a body of at most 16 KiB (413),
 * valid JSON (400) → the idempotency cache (never for `/api/session/*`) → the handler → JSON. An ended token's
 * retry therefore gets 401 and never a cached reply. The only reader of `Authorization` is `auth.ts`'s `bearerToken`;
 * `Cookie` is never read; no request header is ever logged.
 *
 * IDEMPOTENCY (U-K3a review nit 6). The web client sends one key per mutating call and re-sends the
 * same key when it retries after a lost response. The first request's outcome is kept (bounded, in
 * memory) and a retry with that key gets the same answer without calling the service again, so a lost
 * response can never journal a second `sale.line_added`. The same key with a different body is 409.
 *
 * ERRORS (D-436 (3)). A `CheckoutError` answers with its own code and Danish text. EVERYTHING else —
 * a signing error, a DB error, a bug — answers with one generic `{ code: 'INTERNAL', messageDa }`: no
 * message, no cause, no stack, no id. The log line names only the error's class, never its message, so
 * nothing key-related (and no request body) is ever logged.
 */
import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';

import { CorrectionRefusal } from '../../../src/checkout/correction';
import { CheckoutError, type CheckoutErrorCode } from '../../../src/checkout/errors';
import { KitchenError, type KitchenErrorCode } from '../../../src/kitchen';
import { OperatorSessionError, PinInputError, StaffAuthError, type OperatorContext } from '../../../src/staff';
import { guard } from '../../catalogue-admin/guard';
import type { ApiErrorDto } from '../shared/api';
import { bearerToken } from './auth';
import { bootTill, type TillBootOptions, type TillInstance } from './boot';
import { SECURITY_HEADERS } from './headers';
import { DayEndRefusal } from './routes/day-end';
import { matchRoutes, RawReply, RequestError, ROUTES, SessionRefusal, StatusReply } from './routes';
import { loadSite, type StaticSite } from './static';

/** S-1-A (D-421). A literal, never computed, never read from the environment. */
export const LISTEN_HOST = '127.0.0.1';
export const BODY_MAX_BYTES = 16 * 1024;
export const IDEMPOTENCY_MAX = 256;
export const HEADERS_TIMEOUT_MS = 10_000;
export const REQUEST_TIMEOUT_MS = 30_000;
const IDEMPOTENCY_KEY = /^[A-Za-z0-9-]{16,64}$/;
const JSON_TYPE = 'application/json; charset=utf-8';

const DA: Readonly<Record<string, string>> = {
  BAD_REQUEST: 'Forespørgslen kunne ikke læses.',
  FORBIDDEN: 'Adgang nægtet.',
  NOT_FOUND: 'Findes ikke.',
  METHOD_NOT_ALLOWED: 'Den handling er ikke tilladt her.',
  IDEMPOTENCY_KEY_REUSED: 'Forespørgslen kunne ikke gentages. Prøv igen.',
  PAYLOAD_TOO_LARGE: 'Forespørgslen er for stor.',
  UNSUPPORTED_MEDIA_TYPE: 'Forespørgslen har et format, der ikke understøttes.',
  INTERNAL: 'Der skete en fejl. Prøv igen.',
  // U-A7b — PROPOSED Danish copy (owner/UX review before any real use). NOT_SIGNED_IN matches CheckoutError's own text (D-692).
  NOT_SIGNED_IN: 'Du er ikke logget ind. Log ind igen.',
  PIN_REJECTED: 'Forkert PIN.',
  EMPLOYEE_LOCKED: 'Medarbejderen er låst.',
  REGISTER_THROTTLED: 'Vent et øjeblik, og prøv igen.',
  // U-A4b (PLAN-U-A4B): the correction route's refusals.
  NOT_A_MANAGER: 'Kun en leder kan godkende handlingen.',
  CORRECTION_REFUSED: 'Retten kunne ikke gemmes. Prøv igen, eller kontakt ejeren.',
  RECEIPT_MISSING: 'Handlingen er gemt, men kvitteringen mangler. Kontakt ejeren.',
  TENANT_MISMATCH: 'Kassen er sat forkert op. Kontakt ejeren.',
  ORDER_NOT_ON_REGISTER: 'Ordren er ikke åben på denne kasse.',
  // U-K3 (item 8) — PROPOSED Danish copy: the kitchen screen's refusals.
  LINE_SETTLED: 'Varen er allerede betalt eller fjernet fra ordren.',
  ALREADY_DONE: 'Varen er allerede markeret som færdig.',
};

/** HTTP status per CheckoutError code: a refusal of the request (400), a missing line (404), or the order's state (409). */
const CHECKOUT_STATUS: Readonly<Partial<Record<CheckoutErrorCode, number>>> = {
  UNKNOWN_ORDER_LINE: 404,
  EMPTY_ORDER: 409, ORDER_LOCKED: 409, CHECK_PAYMENT: 409, ORDER_NOT_FINALISED: 409,
  TENANT_MISMATCH: 409, RECEIPT_MISSING: 409, FINALISE_REFUSED: 409,
  DRAWER_NOT_OPEN: 409,   // U-D8b (AC-Z.31): a cash tender with no drawer session is a state refusal, not a bad request
  NOT_SIGNED_IN: 401,
  // U-T9: open orders and legs. What is not listed (a label outside the presets, an amount, a partition) is a 400.
  OPEN_ORDERS_FULL: 409, LABEL_IN_USE: 409, ORDER_NOT_PARKED: 409, PART_LOCKED: 409, ORDER_TENDERING: 409,
  TENDER_TAKEN: 409, ORDER_CHANGED: 409, LEG_ID_REUSED: 409, LEG_EXCEEDS_DUE: 409,
  // U-T8b (6-B = A): the close-unpaid exit is a state refusal on an order with no taken leg
  ORDER_NOT_STUCK: 409,
  // U-T8a/U-T8b approval refusals (ApprovalRefusal extends CheckoutError): same statuses as the U-A4b correction route
  PIN_REJECTED: 401, NOT_A_MANAGER: 403, EMPLOYEE_LOCKED: 423, REGISTER_THROTTLED: 429,
};
/** U-K3: a kitchen refusal's status and wire code. An unknown order answers as it does on the order routes (ROUTE-CONFIRMATIONS row 4). */
const KITCHEN_REPLY: Readonly<Record<KitchenErrorCode, readonly [status: number, code: string]>> = {
  UNKNOWN_ORDER: [404, 'ORDER_NOT_ON_REGISTER'],
  LINE_SETTLED: [409, 'LINE_SETTLED'],
  ALREADY_DONE: [409, 'ALREADY_DONE'],
  NOT_SIGNED_IN: [401, 'NOT_SIGNED_IN'],
};
/** The one CheckoutErrorCode spelt differently on the wire (SPEC item 6 §4.6; PLAN §4 U-T0). */
const AUTHORITY_REQUIRED_WIRE = 'authority-required';

interface Reply { readonly status: number; readonly body: unknown; readonly headers?: Readonly<Record<string, string>>; readonly raw?: Buffer }
const fail = (status: number, code: string, headers?: Record<string, string>, extra?: Readonly<Record<string, unknown>>): Reply =>
  ({ status, body: { code, messageDa: DA[code] ?? DA['INTERNAL']!, ...extra } satisfies ApiErrorDto, ...(headers ? { headers } : {}) });

/** D-436 (3): the one place an error leaves the process. Only a CheckoutError's own code and Danish text get out. */
export function toErrorReply(error: unknown): Reply {
  if (error instanceof RequestError) return fail(error.status, error.code);
  // U-D11: a day-end refusal carries its own wire code and SPEC §5.1 Danish text (routes/day-end.ts mapped it); nothing else leaves.
  if (error instanceof DayEndRefusal) return { status: error.status, body: { code: error.code, messageDa: error.messageDa } satisfies ApiErrorDto };
  if (error instanceof SessionRefusal) {
    // 429 also carries `Retry-After` in whole seconds (the body has the exact ms). Nothing else leaves: no employee, no count.
    const retry = error.status === 429 && typeof error.extra['retryAfterMs'] === 'number' ? { 'Retry-After': String(Math.ceil(error.extra['retryAfterMs'] / 1000)) } : undefined;
    return fail(error.status, error.code, retry, error.extra);
  }
  // The session ended between the bearer check and the service (switch, idle, deactivation): the same 401 as no token.
  if (error instanceof OperatorSessionError) return fail(401, 'NOT_SIGNED_IN');
  // U-A4b: the correction route's refusals carry their own stable code and status; `extra` holds only
  // non-sensitive fields (a core refusal's `reason`, `lockedUntil`, `retryAfterMs`). Never the message.
  if (error instanceof CorrectionRefusal) {
    // 429 also carries `Retry-After` in whole seconds (the body has the exact ms), as SessionRefusal does.
    const retry = error.status === 429 && typeof error.extra['retryAfterMs'] === 'number' ? { 'Retry-After': String(Math.ceil(error.extra['retryAfterMs'] / 1000)) } : undefined;
    return fail(error.status, error.code, retry, error.extra);
  }
  if (error instanceof KitchenError) return fail(...KITCHEN_REPLY[error.code]);
  // A malformed PIN or id that got past the edge (it cannot; SA-2): the generic 400, never the value.
  if (error instanceof PinInputError || (error instanceof StaffAuthError && error.code === 'invalid-input')) return fail(400, 'BAD_REQUEST');
  // ROUTE-CONFIRMATIONS row 4: an order on another register and an id that never existed are the same bytes.
  if (error instanceof CheckoutError && (error.code === 'UNKNOWN_ORDER' || error.code === 'ORDER_NOT_ON_REGISTER')) return fail(404, 'ORDER_NOT_ON_REGISTER');
  if (error instanceof CheckoutError && error.code === 'AUTHORITY_REQUIRED') {
    return { status: 403, body: { code: AUTHORITY_REQUIRED_WIRE, messageDa: error.messageDa } satisfies ApiErrorDto };
  }
  if (error instanceof CheckoutError) {
    return { status: CHECKOUT_STATUS[error.code] ?? 400, body: { code: error.code, messageDa: error.messageDa } satisfies ApiErrorDto };
  }
  const name = error instanceof Error && /^[A-Za-z]{1,64}$/.test(error.name) ? error.name : 'unknown';
  console.error(`till-server: internal error (${name})`); // the class only: never a message, cause, stack or body
  return fail(500, 'INTERNAL');
}

/** The request still has body bytes to come (a refusal must close the socket rather than drain them). */
function bodyPending(req: IncomingMessage): boolean {
  if (req.complete) return false;
  const length = req.headers['content-length'];
  return req.headers['transfer-encoding'] !== undefined || (length !== undefined && length !== '0');
}

function write(req: IncomingMessage, res: ServerResponse, status: number, headers: Readonly<Record<string, string>>, body: Buffer): void {
  const close: Record<string, string> = bodyPending(req) ? { Connection: 'close' } : {};
  res.writeHead(status, { ...SECURITY_HEADERS, ...headers, ...close, 'Content-Length': String(body.length) });
  res.end(req.method === 'HEAD' ? undefined : body);
}
function reply(req: IncomingMessage, res: ServerResponse, r: Reply): void {
  // U-D13: a RawReply (the manager download) carries its own content type and pre-encoded body; everything else is JSON.
  const body = r.raw ?? Buffer.from(JSON.stringify(r.body), 'utf8');
  write(req, res, r.status, { 'Content-Type': r.raw !== undefined ? 'text/plain; charset=utf-8' : JSON_TYPE, ...r.headers }, body);
}

/** At most BODY_MAX_BYTES, as text; `null` when it is larger. */
function readBody(req: IncomingMessage): Promise<string | null> {
  const declared = Number(req.headers['content-length'] ?? '0');
  if (declared > BODY_MAX_BYTES) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > BODY_MAX_BYTES) {
        req.removeAllListeners('data');
        resolve(null);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function isJson(req: IncomingMessage): boolean {
  const type = req.headers['content-type'];
  return type !== undefined && /^application\/json\s*(;\s*charset=utf-8\s*)?$/i.test(type);
}

/**
 * One answer per idempotency key, first come; bounded. Only SETTLED entries are evicted (oldest first), so
 * a retry can always join a request still in flight. (The service is serialised, so in-flight entries
 * are few; the map can exceed the bound only while more than IDEMPOTENCY_MAX requests are in flight.)
 */
class IdempotencyCache {
  private readonly entries = new Map<string, { fingerprint: string; reply: Promise<Reply>; settled: boolean }>();
  run(key: string, fingerprint: string, fn: () => Promise<Reply>): Promise<Reply> {
    const seen = this.entries.get(key);
    if (seen !== undefined) return seen.fingerprint === fingerprint ? seen.reply : Promise.resolve(fail(409, 'IDEMPOTENCY_KEY_REUSED'));
    const entry = { fingerprint, reply: fn(), settled: false };
    this.entries.set(key, entry);
    void entry.reply.finally(() => {
      entry.settled = true;
      this.evict();
    });
    return entry.reply;
  }
  private evict(): void {
    for (const [k, e] of this.entries) {
      if (this.entries.size <= IDEMPOTENCY_MAX) return;
      if (e.settled) this.entries.delete(k);
    }
  }
}

async function handle(till: TillInstance, site: StaticSite, cache: IdempotencyCache, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const method = req.method ?? '';
  if (!guard({ method, host: req.headers.host, origin: req.headers.origin, port: req.socket.localPort ?? 0 }).ok) {
    reply(req, res, fail(403, 'FORBIDDEN'));
    return;
  }
  const raw = req.url ?? '';
  const q = raw.indexOf('?');
  const path = q === -1 ? raw : raw.slice(0, q);
  const query = new URLSearchParams(q === -1 ? '' : raw.slice(q + 1)); // U-D13: handlers read the query (only /api/reports/summary uses it)
  const lookup = method === 'HEAD' ? 'GET' : method;

  const file = lookup === 'GET' ? site.get(path) : undefined;
  if (file !== undefined) {
    write(req, res, 200, { 'Content-Type': file.contentType }, file.body);
    return;
  }
  const candidates = matchRoutes(path);
  const hit = candidates.find((c) => c.route.method === lookup);
  if (hit === undefined) {
    const allow = [...new Set(candidates.flatMap((c) => (c.route.method === 'GET' ? ['GET', 'HEAD'] : [c.route.method])))];
    reply(req, res, allow.length === 0 ? fail(404, 'NOT_FOUND') : fail(405, 'METHOD_NOT_ALLOWED', { Allow: allow.join(', ') }));
    return;
  }
  // SA-5 (1): the bearer is resolved BEFORE the content type, the idempotency key, the body and the cache.
  let operator: OperatorContext | undefined;
  let token: string | undefined;
  if (hit.route.auth === 'bearer') {
    token = bearerToken(req.headers);
    // D-1466: a `validateOnly` route (the kitchen poll) resolves the bearer without refreshing idle.
    operator = token === undefined ? undefined : (hit.route.validateOnly === true ? till.auth.resolveNoRefresh(token) : till.auth.resolve(token));
    if (operator === undefined) return reply(req, res, fail(401, 'NOT_SIGNED_IN'));
  }
  // A session route reads nothing from the URL, so a query string on one (e.g. one naming a register) is refused outright.
  if (hit.route.session === true && raw.includes('?')) return reply(req, res, fail(400, 'BAD_REQUEST'));
  const run = (body: unknown): Promise<Reply> => {
    const base = {
      checkout: till.checkout, correction: till.correction, auth: till.auth, params: hit.params, body, query,
      // U-D11: the drawer/report services + the till's own register (D-699's shared runner is inside both services).
      dayEnd: { drawer: till.drawer, reports: till.reports, db: till.db, companyId: till.ctx.companyId, cashRegisterId: till.ctx.cashRegisterId },
      kitchen: till.kitchen,
      // U-T14: the 86-item route's catalogue handle — the till's own db and company only.
      catalogue: { db: till.db, companyId: till.ctx.companyId },
    };
    const result = hit.route.auth === 'bearer'
      ? hit.route.handler({ ...base, operator: operator!, token: token! })
      : hit.route.handler(base);
    return result.then((b) => b instanceof RawReply
      ? { status: b.status, body: undefined, raw: Buffer.from(b.body, 'utf8'), headers: { 'Content-Type': b.contentType, ...b.headers } }
      : b instanceof StatusReply ? { status: b.status, body: b.body } : { status: 200, body: b }, toErrorReply);
  };

  if (hit.route.method === 'GET') {
    reply(req, res, await run(undefined));
    return;
  }
  if (!isJson(req)) return reply(req, res, fail(415, 'UNSUPPORTED_MEDIA_TYPE'));
  // `/api/session/*` neither requires nor reads `Idempotency-Key` and never touches the cache (SA-5 (2), D-580).
  const sessionRoute = hit.route.session === true;
  const key = sessionRoute ? undefined : req.headers['idempotency-key'];
  if (!sessionRoute && (typeof key !== 'string' || !IDEMPOTENCY_KEY.test(key))) return reply(req, res, fail(400, 'BAD_REQUEST'));
  const text = await readBody(req);
  if (text === null) return reply(req, res, fail(413, 'PAYLOAD_TOO_LARGE'));
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return reply(req, res, fail(400, 'BAD_REQUEST'));
  }
  if (sessionRoute) return reply(req, res, await run(body));
  // The fingerprint adds SHA-256(token): another operator replaying this key is a 409, never the first operator's reply (SA-5 (3)).
  const tokenDigest = createHash('sha256').update(token ?? '', 'utf8').digest('hex');
  const fingerprint = createHash('sha256').update(`${hit.route.method} ${path}\n${tokenDigest}\n${text}`).digest('hex');
  reply(req, res, await cache.run(key as string, fingerprint, () => run(body)));
}

/** A request Node could not parse: one minimal answer with the security headers, then the socket goes. */
function onClientError(error: Error & { code?: string }, socket: Duplex): void {
  const inFlight = (socket as Duplex & { _httpMessage?: unknown })._httpMessage;
  if (error.code === 'ECONNRESET' || !socket.writable || (inFlight !== undefined && inFlight !== null)) {
    socket.destroy();
    return;
  }
  const status = error.code === 'HPE_HEADER_OVERFLOW' ? '431 Request Header Fields Too Large'
    : error.code === 'ERR_HTTP_REQUEST_TIMEOUT' ? '408 Request Timeout' : '400 Bad Request';
  const lines = [`HTTP/1.1 ${status}`, ...Object.entries(SECURITY_HEADERS).map(([n, v]) => `${n}: ${v}`), 'Content-Length: 0', 'Connection: close', '', ''];
  socket.end(lines.join('\r\n'), () => socket.destroy());
}

/** The server over a booted till. Exported for tests; `startTill` is the only production caller. */
export function createTillServer(till: TillInstance, site: StaticSite): Server {
  const cache = new IdempotencyCache();
  const server = createServer((req, res) => {
    handle(till, site, cache, req, res).catch((error: unknown) => {
      if (res.headersSent) res.destroy();
      else reply(req, res, toErrorReply(error));
    });
  });
  server.on('clientError', onClientError);
  server.headersTimeout = HEADERS_TIMEOUT_MS;
  server.requestTimeout = REQUEST_TIMEOUT_MS;
  return server;
}

/** Listens on `LISTEN_HOST` and nothing else; refuses to run if bound anywhere else. Port 0 = any free port. */
export function listen(server: Server, port: number): Promise<{ port: number }> {
  return new Promise((resolve, reject) => {
    const failed = (error: Error): void => reject(error);
    server.once('error', failed);
    server.listen(port, LISTEN_HOST, () => {
      server.off('error', failed);
      const address = server.address();
      if (address === null || typeof address === 'string' || address.address !== LISTEN_HOST) {
        server.close();
        reject(new Error(`till: expected to be bound to ${LISTEN_HOST}, got ${JSON.stringify(address)}`));
        return;
      }
      resolve({ port: address.port });
    });
  });
}

export interface RunningTill { readonly port: number; readonly till: TillInstance; close(): Promise<void> }

/** The dev path (D-437 (10)): the in-memory dev boot, the built web app, 127.0.0.1. Nothing else; no production entry may reuse it. */
export async function startTill(port: number, opts: TillBootOptions): Promise<RunningTill> {
  const site = loadSite();
  const till = await bootTill(opts);
  const server = createTillServer(till, site);
  try {
    const bound = await listen(server, port);
    return {
      port: bound.port,
      till,
      close: async () => {
        await new Promise<void>((resolve) => {
          server.close(() => resolve());
          server.closeAllConnections();
        });
        await till.close();
      },
    };
  } catch (error) {
    await till.close();
    throw error;
  }
}

/** For review and tests: every method + path the server answers. */
export const ROUTE_TABLE: readonly string[] = Object.freeze(['GET /', 'GET /assets/*', ...ROUTES.map((r) => `${r.method} ${r.path}`)]);
