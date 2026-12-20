/**
 * U-K5b test support: a real `bootTill()` behind the real server on 127.0.0.1, port 0, opened and closed
 * inside the test process (PLAN §3 U-K5b), plus a raw HTTP client that controls every header (Host,
 * Origin, Content-Type) so the guard can be exercised exactly.
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpRequest, type IncomingHttpHeaders } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'node:http';
import { pathToFileURL } from 'node:url';

import { bootTill, type TillBootOptions, type TillInstance } from '../../../apps/till/server/boot';
import type { DevStaffKey } from '../../../apps/till/server/dev-staff';
import { createTillServer, listen } from '../../../apps/till/server/server';
import { loadSite, type StaticSite } from '../../../apps/till/server/static';
import { JOURNAL_TABLES } from '../../../src/journal/append-only';

export const JS_BODY = 'console.log("till");';

/** A minimal built app on disk: index.html, a manifest and one asset (the real dist is not built in CI). */
export function fakeDist(manifest?: unknown): { url: URL; remove(): void } {
  const dir = mkdtempSync(join(tmpdir(), 'till-dist-'));
  mkdirSync(join(dir, '.vite'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>Kasse 1</title><script type="module" src="/assets/index-abc.js"></script>');
  writeFileSync(join(dir, 'assets', 'index-abc.js'), JS_BODY);
  writeFileSync(join(dir, 'assets', 'index-abc.css'), 'body{}');
  writeFileSync(join(dir, '.vite', 'manifest.json'), JSON.stringify(manifest ?? {
    'index.html': { file: 'assets/index-abc.js', css: ['assets/index-abc.css'], isEntry: true },
  }));
  writeFileSync(join(dir, 'secret.txt'), 'NOT-SERVED');
  return { url: pathToFileURL(`${dir}/`), remove: () => rmSync(dir, { recursive: true, force: true }) };
}

/** Synthetic test PINs for the three dev people (manager: six digits; staff: four). They pass the PIN policy. */
export const TEST_PINS: Readonly<Record<DevStaffKey, string>> = Object.freeze({ manager: '830516', 'staff-1': '4827', 'staff-2': '7391' });

/** Boot options for tests: the fixed test PINs, plus whatever the test overrides (pepper spy, test-clock registry, sweep period). */
export function bootOpts(extra: Partial<TillBootOptions> = {}): TillBootOptions {
  return { obtainPin: async (who) => ({ pin: TEST_PINS[who], confirmation: TEST_PINS[who] }), ...extra };
}

/** The bearer token of the default operator ("staff-1") of each test till, by port; `get`/`post` send it unless told otherwise. */
const defaultTokens = new Map<number, string>();

export interface TestTill {
  readonly port: number;
  readonly till: TillInstance;
  readonly site: StaticSite;
  readonly server: Server;
  close(): Promise<void>;
}

export async function startTestTill(extra: Partial<TillBootOptions> = {}): Promise<TestTill> {
  const dist = fakeDist();
  const site = loadSite(dist.url);
  const till = await bootTill(bootOpts(extra));
  const server = createTillServer(till, site);
  const { port } = await listen(server, 0);
  const t: TestTill = {
    port, till, site, server,
    close: async () => {
      defaultTokens.delete(port);
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
      await till.close();
      dist.remove();
    },
  };
  defaultTokens.set(port, (await signInAs(port, till, 'staff-1')).token);
  return t;
}

/** The dev person's id (the tapped tile). */
export const staffId = (till: TillInstance, who: DevStaffKey): string => till.staff.find((s) => s.key === who)!.employeeId;

/** A real sign-in over HTTP. Does NOT change the default token (use `useToken`). */
export async function signInAs(port: number, till: TillInstance, who: DevStaffKey, pin: string = TEST_PINS[who]): Promise<{ res: Res; token: string }> {
  const res = await raw(port, {
    method: 'POST', path: '/api/session/sign-in', body: JSON.stringify({ employeeId: staffId(till, who), pin }),
    headers: { ...own(port), 'content-type': 'application/json' },
  });
  return { res, token: (res.json as { token?: string } | undefined)?.token ?? '' };
}

/** Makes `token` the one `get`/`post` send for this till. */
export const useToken = (port: number, token: string): void => void defaultTokens.set(port, token);

export interface Res { status: number; headers: IncomingHttpHeaders; text: string; json: unknown }

export interface Req {
  method?: string;
  path: string;
  headers?: Record<string, string | undefined>;
  body?: string;
  host?: string; // the address to connect to (default 127.0.0.1)
}

/** Raw request. Header values set to `undefined` are omitted (e.g. to send no Origin). */
export function raw(port: number, r: Req): Promise<Res> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(r.headers ?? {})) if (v !== undefined) headers[k] = v;
    if (r.body !== undefined) headers['content-length'] = String(Buffer.byteLength(r.body));
    const req = httpRequest({ host: r.host ?? '127.0.0.1', port, method: r.method ?? 'GET', path: r.path, headers, setHost: false }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json: unknown = undefined;
        try { json = JSON.parse(text); } catch { /* not JSON */ }
        resolve({ status: res.statusCode ?? 0, headers: res.headers, text, json });
      });
    });
    req.on('error', reject);
    if (r.body !== undefined) req.write(r.body);
    req.end();
  });
}

/** Same-origin headers, as the till's own page sends them. */
export const own = (port: number): Record<string, string> => ({ host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}` });

export const bearerOf = (port: number): Record<string, string | undefined> => {
  const token = defaultTokens.get(port);
  return token === undefined || token === '' ? {} : { authorization: `Bearer ${token}` };
};

/** GET with the default bearer. Pass `{ authorization: undefined }` to send none. */
export const get = (port: number, path: string, extra: Record<string, string | undefined> = {}): Promise<Res> =>
  raw(port, { path, headers: { host: `127.0.0.1:${port}`, ...bearerOf(port), ...extra } });

export function post(port: number, path: string, body: unknown = {}, extra: Record<string, string | undefined> = {}): Promise<Res> {
  return raw(port, {
    method: 'POST', path, body: JSON.stringify(body),
    headers: { ...own(port), 'content-type': 'application/json', 'idempotency-key': randomUUID(), ...bearerOf(port), ...extra },
  });
}

/** The order the till's screen would show. */
export const shownOrderId = async (port: number, extra: Record<string, string | undefined> = {}): Promise<string> =>
  ((await get(port, '/api/order', extra)).json as { orderId: string }).orderId;
/** "Afslut salg" for the order on screen (U-T9: the body names it). */
export const finalise = async (port: number, tender: unknown = { method: 'cash' }, extra: Record<string, string | undefined> = {}): Promise<Res> =>
  post(port, '/api/order/finalise', { orderId: await shownOrderId(port, extra), tender }, extra);
/** "Ryd ordre" for the order on screen. */
export const clearOrder = async (port: number, extra: Record<string, string | undefined> = {}): Promise<Res> =>
  post(port, '/api/order/clear', { orderId: await shownOrderId(port, extra) }, extra);

export async function journalRows(till: TillInstance): Promise<number> {
  let n = 0;
  for (const t of JOURNAL_TABLES) n += Number((await till.db.query<{ n: bigint }>(`SELECT count(*) AS n FROM ${t}`))[0]!.n);
  return n;
}

export async function events(till: TillInstance, type: string): Promise<number> {
  return Number((await till.db.query<{ n: bigint }>('SELECT count(*) AS n FROM journal_event WHERE event_type = $1', [type]))[0]!.n);
}

/** The first product that needs no modifier choice, as an add-line body. */
export async function simpleLine(port: number): Promise<{ productId: string; variantId: string; optionIds: string[]; quantity: number }> {
  const view = (await get(port, '/api/view')).json as { categories: { products: { productId: string; defaultVariantId: string; available: boolean; modifierGroups: { required: boolean }[] }[] }[] };
  const p = view.categories.flatMap((c) => c.products).find((x) => x.available && x.modifierGroups.every((g) => !g.required))!;
  return { productId: p.productId, variantId: p.defaultVariantId, optionIds: [], quantity: 1 };
}
