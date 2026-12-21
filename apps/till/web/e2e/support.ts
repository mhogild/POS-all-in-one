// Shared e2e helpers (U-K5b). The till server keeps ONE order and ONE journal for the whole run, so every
// test starts by bringing the register back to an empty open order through the page's own origin.
import { expect, type Page } from '@playwright/test';
import { startTill, type RunningTill } from '../../server/server';
import { BASE_URL } from '../playwright.config';

/** The synthetic dev people of `apps/till/server/e2e-main.ts` (NODE_ENV=test; fixed fixture PINs, nothing real). */
export const STAFF = {
  manager: { name: 'Leder D.', pin: '830516' },
  anna: { name: 'Anna D.', pin: '4827' },
  bo: { name: 'Bo D.', pin: '7391' },
} as const;
export type Who = keyof typeof STAFF;

/** Taps the staff tile, then the PIN pad's on-screen digits (the pad has no input), then OK; waits for the till. */
export async function signInAs(page: Page, who: Who): Promise<void> {
  await page.getByTestId('staff-tile').filter({ hasText: STAFF[who].name }).click();
  await expect(page.getByTestId('pin-screen')).toBeVisible();
  for (const d of STAFF[who].pin) await page.getByTestId(`pin-${d}`).click();
  await page.getByTestId('pin-ok').click();
  await expect(page.getByTestId('operator')).toHaveText(STAFF[who].name);
  await expect(page.getByTestId('tile').first()).toBeVisible();
}

/**
 * The page keeps its bearer in module memory (D-884), so a test cannot read it. It reads the one the page itself sent:
 * `watch()` records the Authorization header of the page's own /api/ requests, and `apiGet` replays it.
 */
const bearers = new WeakMap<Page, string>();
export function trackBearer(page: Page, base: string = BASE_URL): void {
  page.on('request', (r) => {
    const a = r.headers()['authorization'];
    if (a && r.url().startsWith(`${base}/api/`)) bearers.set(page, a);
  });
}
export async function apiGet<T>(page: Page, path: string): Promise<T> {
  const authorization = bearers.get(page);
  expect(authorization, 'the page has sent an authenticated /api/ request').toBeDefined();
  return page.evaluate(async ([p, a]) => (await (await fetch(p!, { headers: { Authorization: a! } })).json()) as unknown, [path, authorization!]) as Promise<T>;
}

/** Same bearer, but a POST with a fresh Idempotency-Key; resolves { status, json } (json null when not JSON). */
export async function apiPost<T>(page: Page, path: string, body: unknown = {}): Promise<{ status: number; json: T }> {
  const authorization = bearers.get(page);
  expect(authorization, 'the page has sent an authenticated /api/ request').toBeDefined();
  return page.evaluate(async (arg: { p: string; b: unknown; a: string }) => {
    const res = await fetch(arg.p, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: arg.a, 'Idempotency-Key': crypto.randomUUID() },
      body: JSON.stringify(arg.b),
    });
    return { status: res.status, json: (await res.json().catch(() => null)) as unknown };
  }, { p: path, b: body, a: authorization! }) as Promise<{ status: number; json: T }>;
}

/**
 * Brings the register back to an empty open order and leaves the page SIGNED IN as the manager on the till. The reset
 * signs in through the API from the page (a second session that ends the first), then signs out again; the UI then signs
 * in with the pad like a cashier. Ends on the till with an empty basket.
 *
 * U-D12: the checkout drawer gate is ON (boot.ts literal `true`, D-670/D-711), so the reset also leaves the drawer
 * OPEN (float 1 000,00) unless `openDrawer: false` — every cash sale in the suite needs an open session. An already
 * open session is counted and closed first, so each reset starts from a clean drawer state.
 *
 * `sellForeignOrder`: the manager may not clear an order holding another operator's line, or one rung before its last park, without a
 * manager's approval (6-A = A, U-T8a; the till has no way to give one until U-T8c; BACKLOG B-orphan-z). A spec that leaves such orders behind opts in to selling them instead. Without it a refused clear throws,
 * so the reset still notices when clearing an own order breaks.
 */
export async function resetRegister(page: Page, who: Who = 'manager', opts: { openDrawer?: boolean; sellForeignOrder?: boolean } = {}): Promise<void> {
  const openDrawer = opts.openDrawer ?? true;
  await page.reload(); // drops any token the page held (memory only)
  await expect(page.getByTestId('staff-tile').first()).toBeVisible();
  await page.evaluate(async (arg: { m: typeof STAFF.manager; wantOpen: boolean; sellForeign: boolean }) => {
    const { m, wantOpen, sellForeign } = arg;
    const json = { 'Content-Type': 'application/json' };
    const tiles = ((await (await fetch('/api/staff/tiles')).json()) as { tiles: { employeeId: string; displayName: string }[] }).tiles;
    const id = tiles.find((t) => t.displayName === m.name)!.employeeId;
    const si = await fetch('/api/session/sign-in', { method: 'POST', headers: json, body: JSON.stringify({ employeeId: id, pin: m.pin }) });
    const { token } = (await si.json()) as { token: string };
    const auth = { Authorization: `Bearer ${token}` };
    const post = (path: string, body: unknown = {}) => fetch(path, { method: 'POST', headers: { ...json, ...auth, 'Idempotency-Key': crypto.randomUUID() }, body: JSON.stringify(body) });
    // U-T9: the active order may hold taken legs or a colleague's line, both of which refuse `clear`
    // (TENDER_TAKEN / authority-required). Sell such a leftover by manual card (no drawer needed,
    // D-434) and move on; loop until the active order is an empty open one.
    for (let i = 0; i < 4; i++) {
      const order = (await (await fetch('/api/order', { headers: auth })).json()) as { orderId: string; status: string; lines: unknown[] };
      if (order.status === 'finalised') { await post('/api/order/next'); continue; }
      if (order.lines.length === 0) {
        // An order with taken legs but no lines would still skew `remainingIncl`; sell it too.
        const list = (await (await fetch('/api/orders', { headers: auth })).json()) as { orders: { orderId: string; legs?: unknown[] }[] };
        const active = list.orders.find((o) => o.orderId === order.orderId);
        if ((active?.legs?.length ?? 0) === 0) break;
      }
      const r = await post('/api/order/clear', { orderId: order.orderId });
      if (r.ok) continue;
      const { code } = (await r.json()) as { code: string };
      if (code === 'authority-required' && !sellForeign) throw new Error(`reset: clear was refused with ${code}`);
      const sold = await post('/api/order/finalise', { orderId: order.orderId, tender: { method: 'card-manual', confirmation: 'approved' } });
      if (!sold.ok) throw new Error(`reset: the leftover order could not be sold (${sold.status})`);
      await post('/api/order/next');
    }
    // U-D12: leave the drawer in a known state — close an open one (count it exactly, then close), then open if wanted.
    const drawer = (await (await fetch('/api/drawer', { headers: auth })).json()) as { open: boolean };
    if (drawer.open) {
      const probe = (await (await post('/api/drawer/count', { countedMinor: '0' })).json()) as { expectedMinor: string };
      await post('/api/drawer/count', { countedMinor: probe.expectedMinor });
      await post('/api/drawer/close', {});
    }
    if (wantOpen) await post('/api/drawer/open', { floatMinor: '100000' });
    await fetch('/api/session/sign-out', { method: 'POST', headers: { ...json, ...auth }, body: '{}' });
  }, { m: STAFF.manager, wantOpen: openDrawer, sellForeign: opts.sellForeignOrder ?? false });
  await page.reload();
  await signInAs(page, who);
  await expect(page.getByTestId('basket-line')).toHaveCount(0);
}

/** Console errors, page errors, CSP violations and any request off this origin. */
export function watch(page: Page, base: string = BASE_URL): string[] {
  const problems: string[] = [];
  trackBearer(page, base);
  page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`));
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('request', (r) => !r.url().startsWith(base) && !r.url().startsWith('data:') && problems.push(`request: ${r.url()}`));
  return problems;
}

/** "Salg nr. N" on the locked head, as a number. */
export async function saleNr(page: Page): Promise<number> {
  const text = (await page.getByTestId('final-head').textContent()) ?? '';
  const m = /Salg nr\. (\d+)/.exec(text);
  expect(m, text).not.toBeNull();
  return Number(m![1]);
}

/**
 * U-D12: boots a SECOND real till in the test process (same `startTill` as `e2e-main.ts`, fixed synthetic PINs,
 * idle 300 s) on its own loopback port, so the day-end spec can read the journal directly (`server.till.db`) while
 * the browser drives the real UI over HTTP. The Playwright `webServer` (BASE_URL) keeps serving the other specs.
 */
export async function startInProcessTill(port: number): Promise<RunningTill> {
  process.env['NODE_ENV'] ??= 'test'; // bootTill's dev-only gate (the webServer sets it for e2e-main.ts; the worker needs it too)
  return startTill(port, {
    obtainPin: async (who) => {
      const pin = who === 'manager' ? STAFF.manager.pin : who === 'staff-1' ? STAFF.anna.pin : STAFF.bo.pin;
      return { pin, confirmation: pin };
    },
    idleSeconds: 300,
  });
}

