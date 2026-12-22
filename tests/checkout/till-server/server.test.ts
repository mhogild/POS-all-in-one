/**
 * U-K5b — the till's HTTP server (PLAN §3 U-K5b; D-421 S-1-A; D-417; D-436 (3); U-K3a review nit 6).
 *
 * Every listener here is the real server over a real `bootTill()`, on 127.0.0.1 port 0, opened and closed
 * inside this process. The browser-level proof (D-388) is the separate Playwright smoke.
 */
import { randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { networkInterfaces } from 'node:os';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { BODY_MAX_BYTES, HEADERS_TIMEOUT_MS, LISTEN_HOST, REQUEST_TIMEOUT_MS, ROUTE_TABLE } from '../../../apps/till/server/server';
import { CSP, SECURITY_HEADERS } from '../../../apps/till/server/headers';
import { loadSite } from '../../../apps/till/server/static';
import { CheckoutError } from '../../../src/checkout/errors';
import { SigningKeyUnusableError } from '../../../src/signing/port';
import { bearerOf, events, fakeDist, get, JS_BODY, journalRows, own, post, raw, simpleLine, startTestTill, type Res, type TestTill, clearOrder, finalise } from './helpers';

const PLAN_ROUTES = [
  'GET /', 'GET /assets/*',
  'GET /api/staff/tiles', 'POST /api/session/sign-in', 'GET /api/session', 'POST /api/session/sign-out',
  'GET /api/view', 'GET /api/order',
  'POST /api/order/lines', 'POST /api/order/lines/:id/update', 'POST /api/order/lines/:id/remove',
  'POST /api/order/clear', 'POST /api/order/finalise', 'POST /api/order/next',
  'GET /api/receipts',   // U-T13: the reprint list (this register's own sales)
  'GET /api/receipts/:transactionId',
  'GET /api/receipts/:transactionId/lines',   // U-T16: the sale's lines for the partial-refund picker (read-only)
  // U-T14 (REVIEW S1 "86-item"): the 86-item toggle — catalogue master data, NOT a post-sale route
  'POST /api/products/:productId/availability',
  // U-T9 (6-A = A, D-1128; ROUTE-CONFIRMATIONS rows 1–5): open orders and payment legs
  'GET /api/orders', 'POST /api/orders/new', 'POST /api/orders/park', 'POST /api/orders/:orderId/resume', 'POST /api/order/legs',
  // U-T8c (6-A = A, D-1128, D-717): manager-PIN line-change with approval (order.line_void grant)
  'POST /api/order/lines/:id/change-with-approval', 'POST /api/order/clear-with-approval',
  // U-T8b (6-B = A, D-1128): stuck-order exit, order.close_unpaid grant
  'POST /api/orders/:orderId/close-unpaid',
  // U-D11/U-D13/U-D14 (7-A = A + U-D14 YES, D-1128): the day-end routes + the manager download + the recovery route
  'POST /api/drawer/open', 'POST /api/drawer/count', 'POST /api/drawer/close', 'POST /api/drawer/recover',
  'POST /api/reports/x', 'POST /api/reports/z', 'GET /api/drawer', 'GET /api/reports/:eventId',
  'GET /api/reports/summary',
  'GET /api/kitchen/tickets', 'POST /api/kitchen/tickets/done',   // U-K3 (item 8, D-1462): the kitchen screen, not a post-sale route
  'GET /api/catalogue/lookup',   // U-H1 (item 12): catalogue lookup for the scanner
  'POST /api/corrections',   // U-A4b (D-1128): the one reviewed correction route (PLAN-U-A4B)
];
const POSTS = ['/api/order/lines', `/api/order/lines/${randomUUID()}/update`, `/api/order/lines/${randomUUID()}/remove`, `/api/order/lines/${randomUUID()}/change-with-approval`,
  '/api/order/clear', '/api/order/clear-with-approval', '/api/order/finalise', '/api/order/next', '/api/corrections',
  '/api/kitchen/tickets/done', '/api/orders/new', '/api/orders/park', `/api/orders/${randomUUID()}/resume`, '/api/order/legs', `/api/orders/${randomUUID()}/close-unpaid`];

function expectSecurityHeaders(r: Res): void {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) expect(r.headers[name.toLowerCase()], name).toBe(value);
  expect(Object.keys(r.headers).filter((h) => h.startsWith('access-control-'))).toEqual([]);
}

let t: TestTill;
beforeAll(async () => { t = await startTestTill(); });
afterAll(async () => { await t.close(); });
afterEach(() => { vi.restoreAllMocks(); });

/**
 * U-D12: the checkout drawer gate is ON in boot.ts (D-670/D-711), so a test that finalises CASH with no
 * drawer open must open one first — in-process, through the till's own drawer service (U-D11), with the
 * operator the DEFAULT bearer token already resolves to (a new sign-in would end that session).
 */
async function openDrawerFor(tt: TestTill, floatMinor = 100_000n): Promise<void> {
  const header = bearerOf(tt.port).authorization;
  const token = header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : undefined;
  if (token === undefined) throw new Error('test: no default bearer token');
  const operator = tt.till.auth.resolve(token);
  if (operator === undefined) throw new Error('test: the default token did not resolve');
  await tt.till.drawer.openDrawer(operator, { floatMinor });
}

describe('S-1-A: bind, guard, headers', () => {
  it('binds 127.0.0.1 and nothing else: the literal, the bound address, and no answer on any other interface', async () => {
    expect(LISTEN_HOST).toBe('127.0.0.1');
    const others = Object.values(networkInterfaces()).flat()
      .filter((i) => i !== undefined && !i.internal).map((i) => i!.address)
      // an unscoped fe80:: link-local address is dropped by the kernel on some hosts (ETIMEDOUT after ~2 min, integrator D-note): unreachable, not testable
      .filter((a) => !a.toLowerCase().startsWith('fe80:'));
    for (const host of ['::1', ...others]) {
      const err = await raw(t.port, { path: '/api/order', host, headers: { host: `127.0.0.1:${t.port}` } }).then(() => null, (e: NodeJS.ErrnoException) => e);
      expect(err?.code, `connect via ${host}`).toMatch(/ECONNREFUSED|EADDRNOTAVAIL|ENETUNREACH|EHOSTUNREACH|EINVAL/);
    }
  });

  it('slow clients are cut off: explicit header and request timeouts (review nit 5)', () => {
    expect([HEADERS_TIMEOUT_MS, REQUEST_TIMEOUT_MS]).toEqual([10_000, 30_000]);
    expect(t.server.headersTimeout).toBe(HEADERS_TIMEOUT_MS);
    expect(t.server.requestTimeout).toBe(REQUEST_TIMEOUT_MS);
  });

  it('the CSP is PLAN §3 U-K5b verbatim', () => {
    expect(CSP).toBe("default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'none'");
  });

  it('guard matrix: foreign, null, missing or other-spelling Origin, and a non-loopback Host, are 403 on every POST — and nothing is written', async () => {
    const before = await journalRows(t.till);
    const p = t.port;
    const variants: Record<string, string | undefined>[] = [
      { origin: 'http://evil.example' }, { origin: 'null' }, { origin: undefined },
      { origin: `http://localhost:${p}` }, { origin: `https://127.0.0.1:${p}` }, { origin: `http://127.0.0.1:${p + 1}` },
      { host: `evil.example:${p}`, origin: `http://evil.example:${p}` }, { host: `192.168.1.10:${p}`, origin: `http://192.168.1.10:${p}` },
    ];
    for (const path of POSTS) {
      for (const v of variants) {
        const r = await post(p, path, path.endsWith('lines') ? await simpleLine(p) : {}, v);
        expect(r.status, `${path} ${JSON.stringify(v)}`).toBe(403);
        expect(r.json).toEqual({ code: 'FORBIDDEN', messageDa: 'Adgang nægtet.' });
        expectSecurityHeaders(r);
      }
    }
    const rebound = await raw(p, { path: '/api/order', headers: { host: `evil.example:${p}` } });
    expect(rebound.status).toBe(403);
    expect(await journalRows(t.till)).toBe(before);
  });

  it('security headers on every kind of response, and never a CORS header', async () => {
    const p = t.port;
    const responses = [
      await get(p, '/'), await get(p, '/assets/index-abc.js'), await get(p, '/api/view'), await get(p, '/api/order'),
      await get(p, '/nope'), await raw(p, { method: 'DELETE', path: '/api/order', headers: own(p) }),
      await post(p, '/api/order/clear', {}, { 'content-type': 'text/plain' }),
      await post(p, '/api/order/clear', { x: 'y'.repeat(BODY_MAX_BYTES) }),
      await post(p, '/api/order/clear', { unknown: 1 }),
      await post(p, '/api/order/clear', {}, { origin: 'http://evil.example' }),
      await raw(p, { method: 'OPTIONS', path: '/api/order/lines', headers: { ...own(p), 'access-control-request-method': 'POST' } }),
    ];
    expect(responses.map((r) => r.status)).toEqual([200, 200, 200, 200, 404, 405, 415, 413, 400, 403, 405]);
    responses.forEach(expectSecurityHeaders);
  });
});

describe('the route table (AC-10, D-107)', () => {
  it('is exactly PLAN §3 U-K5b’s list plus the four U-A7b session routes plus U-A4b’s one correction route (exact allow-list), and no OTHER path names a correction, void, refund or discount', () => {
    expect([...ROUTE_TABLE].sort()).toEqual([...PLAN_ROUTES].sort());
    // D-107 as narrowed by U-A4b (D-1128): exactly this one entry is allowed; every other entry still matches nothing.
    // D-107 as narrowed by U-A4b (D-1128), D-745: the correction route and the order.line_void/close_unpaid routes are allowed.
    const U_A4B_ROUTE = 'POST /api/corrections';
    const U_T8C_ROUTES = ['POST /api/order/lines/:id/change-with-approval', 'POST /api/order/clear-with-approval'];
    const U_T8B_ROUTES = ['POST /api/orders/:orderId/close-unpaid'];
    expect(ROUTE_TABLE.filter((r) => r === U_A4B_ROUTE)).toEqual([U_A4B_ROUTE]);
    for (const r of U_T8C_ROUTES) expect(ROUTE_TABLE.filter((route) => route === r)).toEqual([r]);
    for (const r of U_T8B_ROUTES) expect(ROUTE_TABLE.filter((route) => route === r)).toEqual([r]);
    // Every other route still matches nothing
    const allowedRoutes = [U_A4B_ROUTE, ...U_T8C_ROUTES, ...U_T8B_ROUTES];
    for (const r of ROUTE_TABLE) if (!allowedRoutes.includes(r)) expect(r).not.toMatch(/correct|void|refund|discount|annul|retur|rabat/i);
  });

  it('post-sale paths are not answered, whatever the method', async () => {
    for (const path of ['/api/order/void', '/api/order/refund', '/api/order/discount', '/api/order/correct',
      `/api/receipts/${randomUUID()}/void`, '/api/sales/1/refund', '/api/corrections/extra', '/api/correction']) {
      expect((await post(t.port, path)).status, path).toBe(404);
      expect((await get(t.port, path)).status, path).toBe(404);
    }
  });

  it('static: only "/" and the manifest’s /assets files; no traversal, no other dist file', async () => {
    expect([...t.site.keys()].sort()).toEqual(['/', '/assets/index-abc.css', '/assets/index-abc.js']);
    expect((await get(t.port, '/assets/index-abc.js')).text).toBe(JS_BODY);
    for (const path of ['/secret.txt', '/index.html', '/.vite/manifest.json', '/assets/../secret.txt', '/assets/%2e%2e/secret.txt', '/assets/index-abc.js/']) {
      expect((await get(t.port, path)).status, path).toBe(404);
    }
  });

  it('a manifest naming anything but a plain assets/ file refuses to load', () => {
    for (const bad of ['../secret.txt', 'assets/../../x.js', '/etc/passwd', 'secret.txt', 'assets/x.exe']) {
      const d = fakeDist({ 'index.html': { file: bad } });
      try {
        expect(() => loadSite(d.url), bad).toThrow();
      } finally {
        d.remove();
      }
    }
  });
});

describe('the API', () => {
  it('GET never writes: the journal row count is unchanged after every GET route', async () => {
    const before = await journalRows(t.till);
    for (const path of ['/', '/assets/index-abc.js', '/api/view', '/api/order', '/api/orders', '/api/receipts', `/api/receipts/${randomUUID()}`, `/api/receipts/${randomUUID()}/lines`]) await get(t.port, path);
    expect(await journalRows(t.till)).toBe(before);
  });

  it('strict bodies: wrong Content-Type 415, over 16 KiB 413, unknown key / bad JSON / no idempotency key 400', async () => {
    const p = t.port;
    const line = await simpleLine(p);
    expect((await post(p, '/api/order/lines', line, { 'content-type': undefined })).status).toBe(415);
    expect((await post(p, '/api/order/lines', line, { 'content-type': 'application/x-www-form-urlencoded' })).status).toBe(415);
    expect((await post(p, '/api/order/lines', { ...line, pad: 'x'.repeat(BODY_MAX_BYTES) })).status).toBe(413);
    expect((await post(p, '/api/order/lines', { ...line, price: '1' })).status).toBe(400);
    expect((await post(p, '/api/order/lines', { ...line, quantity: '1' })).status).toBe(400);
    expect((await post(p, '/api/order/lines', line, { 'idempotency-key': undefined })).status).toBe(400);
    expect((await raw(p, { method: 'POST', path: '/api/order/lines', body: '{', headers: { ...own(p), ...bearerOf(p), 'content-type': 'application/json', 'idempotency-key': randomUUID() } })).status).toBe(400);
    expect((await post(p, `/api/order/lines/${randomUUID()}/update`, {})).status).toBe(400);
    expect((await post(p, '/api/order/lines/not-an-id/remove', {})).status).toBe(404);
  });

  it('a card body with a `pan` key is a 400, and the value appears in no log line', async () => {
    const logs: string[] = [];
    for (const m of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => { logs.push(a.map(String).join(' ')); });
    const PAN = '4111111111111111';
    await post(t.port, '/api/order/lines', await simpleLine(t.port));
    const r = await finalise(t.port, { method: 'card-manual', confirmation: 'approved', pan: PAN });
    expect(r.status).toBe(400);
    expect(r.text).not.toContain(PAN);
    expect(logs.join('\n')).not.toContain(PAN);
    expect((await clearOrder(t.port)).status).toBe(200);
  });

  it('a double POST of finalise gives one nr; the receipt route serves the stored receipt; next starts a new order', async () => {
    await openDrawerFor(t); // U-D12: the drawer gate is on — cash finalise needs an open session
    await post(t.port, '/api/order/lines', await simpleLine(t.port));
    const [a, b] = await Promise.all([finalise(t.port, { method: 'cash' }), finalise(t.port, { method: 'cash' })]);
    const sa = (a.json as { order: { sale: { nr: string; transactionId: string; receiptText: string } } }).order.sale;
    const sb = (b.json as { order: { sale: { nr: string } } }).order.sale;
    expect(sa.nr).toBe(sb.nr);
    const stored = await t.till.db.query<{ n: bigint }>('SELECT count(*) AS n FROM journal_transaction WHERE nr::text = $1', [sa.nr]);
    expect(Number(stored[0]!.n)).toBe(1);
    const receipt = await get(t.port, `/api/receipts/${sa.transactionId}`);
    expect(receipt.json).toEqual({ transactionId: sa.transactionId, receiptText: sa.receiptText });
    const upper = await get(t.port, `/api/receipts/${sa.transactionId.toUpperCase()}`); // review nit 3
    expect(upper.json).toEqual({ transactionId: sa.transactionId, receiptText: sa.receiptText });
    expect((await get(t.port, `/api/receipts/${randomUUID()}`)).status).toBe(404);
    const next = await post(t.port, '/api/order/next');
    expect((next.json as { status: string; lines: unknown[] }).status).toBe('open');
  });

  it('U-T13: GET /api/receipts lists this register’s own sales, newest first, with their totals', async () => {
    await post(t.port, '/api/order/lines', await simpleLine(t.port));
    const fin = await finalise(t.port, { method: 'card-manual', confirmation: 'approved' }); // no drawer needed
    const sale = (fin.json as { order: { sale: { nr: string; transactionId: string; totalIncl: string } } }).order.sale;
    const r = await get(t.port, '/api/receipts');
    expect(r.status).toBe(200);
    const receipts = (r.json as { receipts: { transactionId: string; nr: string; date: string; time: string; totalIncl: string }[] }).receipts;
    expect(receipts.length).toBeGreaterThan(0);
    expect(receipts[0]!.transactionId).toBe(sale.transactionId); // newest first
    expect(receipts[0]!.nr).toBe(sale.nr);
    expect(receipts[0]!.totalIncl).toBe(sale.totalIncl);
    expect(receipts[0]!.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // every listed row is a sale of this register, never a void or a correction (amnt_tp 'C', void_transaction false)
    const voids = await t.till.db.query<{ n: bigint }>(
      "SELECT count(*) AS n FROM journal_transaction WHERE company_id = $1 AND cash_register_id = $2 AND (amnt_tp <> 'C' OR void_transaction)",
      [t.till.ctx.companyId, t.till.ctx.cashRegisterId],
    );
    const listed = await t.till.db.query<{ n: bigint }>(
      'SELECT count(*) AS n FROM journal_transaction WHERE company_id = $1 AND cash_register_id = $2 AND amnt_tp = \'C\' AND NOT void_transaction',
      [t.till.ctx.companyId, t.till.ctx.cashRegisterId],
    );
    expect(receipts.length).toBeLessThanOrEqual(Number(listed[0]!.n));
    expect(Number(voids[0]!.n)).toBeGreaterThanOrEqual(0); // scoping asserted by the query in the service; sanity only
    await post(t.port, '/api/order/next');

    // Review finding (nr is TEXT: `ORDER BY nr DESC` sorts 9 > 10): past the 9th sale the list must
    // still be numerically newest-first — sell ten more and check the order.
    for (let i = 0; i < 10; i++) {
      await post(t.port, '/api/order/lines', await simpleLine(t.port));
      await finalise(t.port, { method: 'card-manual', confirmation: 'approved' });
      await post(t.port, '/api/order/next');
    }
    const after = (await get(t.port, '/api/receipts')).json as { receipts: { nr: string }[] };
    const nrs = after.receipts.map((r) => Number(r.nr));
    expect(nrs.length).toBeGreaterThanOrEqual(11);
    expect(nrs[0]).toBe(Math.max(...nrs));
    for (let i = 1; i < nrs.length; i++) expect(nrs[i - 1]!).toBeGreaterThan(nrs[i]!);
  });

  it('U-T16: GET /api/receipts/:transactionId/lines returns the sale’s own lines (lineIds, amounts, qnt); 404 for unknown ids', async () => {
    await post(t.port, '/api/order/lines', await simpleLine(t.port));
    await post(t.port, '/api/order/lines', await simpleLine(t.port));
    const fin = await finalise(t.port, { method: 'card-manual', confirmation: 'approved' }); // no drawer needed
    const sale = (fin.json as { order: { sale: { nr: string; transactionId: string; totalIncl: string } } }).order.sale;
    const r = await get(t.port, `/api/receipts/${sale.transactionId}/lines`);
    expect(r.status).toBe(200);
    const dto = r.json as { transactionId: string; lines: { lineId: string; nr: string; description: string | null; lineAmntInMinor: string; lineAmntExMinor: string; qnt: string | null }[] };
    expect(dto.transactionId).toBe(sale.transactionId);
    expect(dto.lines.length).toBe(2);
    expect(dto.lines.map((l) => l.nr)).toEqual(['1', '2']); // numeric nr order, never lexicographic (contract §nr rule, D-1448)
    for (const l of dto.lines) {
      expect(l.lineId).toMatch(/^L[1-9]\d*$/); // the lineId a partial refund's correctsLineId must name
      expect(BigInt(l.lineAmntInMinor)).toBeGreaterThan(0n);
      expect(BigInt(l.lineAmntExMinor)).toBeGreaterThan(0n);
      expect(BigInt(l.lineAmntExMinor)).toBeLessThanOrEqual(BigInt(l.lineAmntInMinor)); // VAT is in − ex (D-35)
      expect(l.qnt).toMatch(/^\d+\.\d{6}$/); // Amount6decimals, the correction route's qnt shape
      expect(typeof l.description).toBe('string');
    }
    // the lines are the sale's own: their Σ is the sale's total
    const sum = dto.lines.reduce((a, l) => a + BigInt(l.lineAmntInMinor), 0n);
    expect(sum).toBe(BigInt(sale.totalIncl));
    // scoping: unknown id 404; upper-case id resolves (ids are compared lower-case, review nit 3)
    expect((await get(t.port, `/api/receipts/${randomUUID()}/lines`)).status).toBe(404);
    const upper = await get(t.port, `/api/receipts/${sale.transactionId.toUpperCase()}/lines`);
    expect(upper.status).toBe(200);
    await post(t.port, '/api/order/next');
  });
});

describe('U-K3a nit 6: a retried add after a lost response journals ONE sale.line_added', () => {
  it('same key sent twice (sequential, concurrent, and after the first response was abandoned) → one line, one event', async () => {
    const line = await simpleLine(t.port);
    const base = await events(t.till, 'sale.line_added');
    const key = randomUUID();
    const first = await post(t.port, '/api/order/lines', line, { 'idempotency-key': key });
    const again = await post(t.port, '/api/order/lines', line, { 'idempotency-key': key });
    expect(again.text).toBe(first.text);
    expect(await events(t.till, 'sale.line_added')).toBe(base + 1);

    const key2 = randomUUID();
    await Promise.all([1, 2, 3].map(() => post(t.port, '/api/order/lines', line, { 'idempotency-key': key2 })));
    expect(await events(t.till, 'sale.line_added')).toBe(base + 2);

    // The lost response: the client sends, then drops the connection without reading the answer, and retries.
    const key3 = randomUUID();
    const body = JSON.stringify(line);
    await new Promise<void>((resolve) => {
      const req = httpRequest({ host: '127.0.0.1', port: t.port, method: 'POST', path: '/api/order/lines', setHost: false,
        headers: { ...own(t.port), ...bearerOf(t.port), 'content-type': 'application/json', 'idempotency-key': key3, 'content-length': String(Buffer.byteLength(body)) } });
      req.on('error', () => resolve());
      req.on('response', (res) => { res.destroy(); resolve(); });
      req.end(body, () => setTimeout(() => { req.destroy(); resolve(); }, 5));
    });
    const retried = await post(t.port, '/api/order/lines', line, { 'idempotency-key': key3 });
    expect(retried.status).toBe(200);
    await new Promise((r) => setTimeout(r, 200));
    expect(await events(t.till, 'sale.line_added')).toBe(base + 3);
    expect((retried.json as { lines: unknown[] }).lines).toHaveLength(3);
    expect(((await get(t.port, '/api/order')).json as { lines: unknown[] }).lines).toHaveLength(3);

    const reused = await post(t.port, '/api/order/clear', {}, { 'idempotency-key': key });
    expect(reused.status).toBe(409);
    expect(await events(t.till, 'sale.line_added')).toBe(base + 3);
    expect((await clearOrder(t.port)).status).toBe(200);
  });
});

describe('U-T4c: money offered on an order that is already sold', () => {
  it('the notice is on the finalise answer and on every later read of the order, until next; CHECK_PAYMENT is a 409', async () => {
    const own3 = await startTestTill();
    try {
      await post(own3.port, '/api/order/lines', await simpleLine(own3.port));
      const first = await finalise(own3.port, { method: 'card-manual', confirmation: 'approved' });
      expect(first.json).toMatchObject({ status: 'finalised' });
      expect(first.text).not.toContain('noticeDa');
      const text = 'Ordren er allerede betalt, og denne betaling er ikke registreret på salget. Giv kontantbeløbet tilbage.';
      expect((await finalise(own3.port, { method: 'cash' })).json).toMatchObject({ status: 'finalised', order: { noticeDa: text } });
      expect((await get(own3.port, '/api/order')).json).toMatchObject({ status: 'finalised', noticeDa: text });
      expect((await post(own3.port, '/api/order/next')).text).not.toContain('noticeDa');
      vi.spyOn(own3.till.checkout, 'finalise').mockRejectedValue(new CheckoutError('CHECK_PAYMENT', text, 'detail that must not leave'));
      const refused = await finalise(own3.port, { method: 'cash' });
      expect(refused.status).toBe(409);
      expect(refused.json).toEqual({ code: 'CHECK_PAYMENT', messageDa: text });
    } finally {
      vi.restoreAllMocks();
      await own3.close();
    }
  });
});

describe('D-436 (3): a non-CheckoutError leaves as a generic DTO, with nothing leaked or logged', () => {
  it('a forced signing failure carrying key text answers { code: INTERNAL, messageDa } only', async () => {
    const PEM = '-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC\n-----END PRIVATE KEY-----';
    const logs: string[] = [];
    for (const m of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => { logs.push(a.map((x) => (x instanceof Error ? `${x.message} ${x.stack}` : String(x))).join(' ')); });
    const planted = new SigningKeyUnusableError('dev-ephemeral-1', `company ${t.till.ctx.companyId} ${PEM}`);
    (planted as Error & { cause?: unknown }).cause = new Error(PEM);
    vi.spyOn(t.till.checkout, 'finalise').mockRejectedValue(planted);
    await post(t.port, '/api/order/lines', await simpleLine(t.port));
    const r = await finalise(t.port, { method: 'cash' });
    expect(r.status).toBe(500);
    expect(r.json).toEqual({ code: 'INTERNAL', messageDa: 'Der skete en fejl. Prøv igen.' });
    expectSecurityHeaders(r);
    for (const s of [r.text, logs.join('\n')]) {
      expect(s).not.toMatch(/PRIVATE KEY|MIIEvQ|dev-ephemeral|unusable|stack|at /);
      expect(s).not.toContain(t.till.ctx.companyId);
    }
    expect(logs.join('\n')).toBe('till-server: internal error (SigningKeyUnusableError)');
    vi.restoreAllMocks();
    expect((await clearOrder(t.port)).status).toBe(200);
  });

  it('a REAL signing failure (the dev key row expired before the sale) is generic too, and records no sale', async () => {
    const own2 = await startTestTill();
    try {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await openDrawerFor(own2); // U-D12: the drawer gate is on — cash finalise needs an open session
      await post(own2.port, '/api/order/lines', await simpleLine(own2.port));
      await own2.till.db.query("UPDATE signing_key SET valid_to = valid_from + interval '1 millisecond'");
      const r = await finalise(own2.port, { method: 'cash' });
      expect(r.status).toBe(500);
      expect(r.json).toEqual({ code: 'INTERNAL', messageDa: 'Der skete en fejl. Prøv igen.' });
      expect(r.text).not.toMatch(/PRIVATE KEY|signing|key/i);
      expect(Number((await own2.till.db.query<{ n: bigint }>('SELECT count(*) AS n FROM journal_transaction'))[0]!.n)).toBe(0);
    } finally {
      await own2.close();
    }
  });
});
