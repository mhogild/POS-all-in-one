// Shared e2e helpers (U-K5b). The till server keeps ONE order and ONE journal for the whole run, so every
// test starts by bringing the register back to an empty open order through the page's own origin.
import { expect, type Page } from '@playwright/test';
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
export function trackBearer(page: Page): void {
  page.on('request', (r) => {
    const a = r.headers()['authorization'];
    if (a && r.url().startsWith(`${BASE_URL}/api/`)) bearers.set(page, a);
  });
}
export async function apiGet<T>(page: Page, path: string): Promise<T> {
  const authorization = bearers.get(page);
  expect(authorization, 'the page has sent an authenticated /api/ request').toBeDefined();
  return page.evaluate(async ([p, a]) => (await (await fetch(p!, { headers: { Authorization: a! } })).json()) as unknown, [path, authorization!]) as Promise<T>;
}

/**
 * Brings the register back to an empty open order and leaves the page SIGNED IN as the manager on the till. The reset
 * signs in through the API from the page (a second session that ends the first), then signs out again; the UI then signs
 * in with the pad like a cashier. Ends on the till with an empty basket.
 */
export async function resetRegister(page: Page, who: Who = 'manager'): Promise<void> {
  await page.reload(); // drops any token the page held (memory only)
  await expect(page.getByTestId('staff-tile').first()).toBeVisible();
  await page.evaluate(async (m) => {
    const json = { 'Content-Type': 'application/json' };
    const tiles = ((await (await fetch('/api/staff/tiles')).json()) as { tiles: { employeeId: string; displayName: string }[] }).tiles;
    const id = tiles.find((t) => t.displayName === m.name)!.employeeId;
    const si = await fetch('/api/session/sign-in', { method: 'POST', headers: json, body: JSON.stringify({ employeeId: id, pin: m.pin }) });
    const { token } = (await si.json()) as { token: string };
    const auth = { Authorization: `Bearer ${token}` };
    const post = (path: string) => fetch(path, { method: 'POST', headers: { ...json, ...auth, 'Idempotency-Key': crypto.randomUUID() }, body: '{}' });
    const order = (await (await fetch('/api/order', { headers: auth })).json()) as { status: string; lines: unknown[] };
    if (order.status === 'finalised') await post('/api/order/next');
    else if (order.lines.length > 0) {
      const r = await post('/api/order/clear');
      if (r.status === 409) await post('/api/order/next'); // recorded without a receipt (D-434)
    }
    await fetch('/api/session/sign-out', { method: 'POST', headers: { ...json, ...auth }, body: '{}' });
  }, STAFF.manager);
  await page.reload();
  await signInAs(page, who);
  await expect(page.getByTestId('basket-line')).toHaveCount(0);
}

/** Console errors, page errors, CSP violations and any request off this origin. */
export function watch(page: Page): string[] {
  const problems: string[] = [];
  trackBearer(page);
  page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`));
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('request', (r) => !r.url().startsWith(BASE_URL) && !r.url().startsWith('data:') && problems.push(`request: ${r.url()}`));
  return problems;
}

/** "Salg nr. N" on the locked head, as a number. */
export async function saleNr(page: Page): Promise<number> {
  const text = (await page.getByTestId('final-head').textContent()) ?? '';
  const m = /Salg nr\. (\d+)/.exec(text);
  expect(m, text).not.toBeNull();
  return Number(m![1]);
}
