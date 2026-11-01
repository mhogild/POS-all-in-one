// U-A7c (PLAN-AUTH-UNITS §4.3 ACs 1-5, 7; SA-6): tiles -> PIN pad -> till, wrong PIN, lock, switch, idle, sign-out, in real
// Chromium against apps/till/server/e2e-main.ts (synthetic PINs, idle 15 s). Bo D. is used ONLY by the lock test: five wrong
// PINs lock an employee for a minute, and no other spec signs in as Bo.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { BASE_URL } from '../playwright.config';
import { apiGet, resetRegister, signInAs, STAFF, watch, type Who } from './support';

/**
 * `watch()` plus: a 401/423 anywhere but the sign-in route (or a path the test expects) is a problem. Chromium's console
 * line for a refused fetch carries no URL, so the console filter below is paired with this response check (review N-2).
 */
function watchAuth(page: Page, allowed: string[] = []): string[] {
  const problems = watch(page);
  page.on('response', (r) => {
    const path = new URL(r.url()).pathname;
    if ((r.status() === 401 || r.status() === 423) && path !== '/api/session/sign-in' && !allowed.includes(path)) problems.push(`unexpected ${r.status()} on ${path}`);
  });
  return problems;
}

const tile = (page: Page, name: string) => page.getByTestId('tile').filter({ hasText: name }).first();
/** A refused sign-in or call is a 4xx the browser logs as a console error; those are expected here, nothing else is. */
const unexpected = (problems: string[]) => problems.filter((p) => !/status of (401|423)/.test(p));

async function typePin(page: Page, pin: string) {
  for (const d of pin) await page.getByTestId(`pin-${d}`).click();
  await page.getByTestId('pin-ok').click();
}
async function pickTile(page: Page, who: Who) {
  await page.getByTestId('staff-tile').filter({ hasText: STAFF[who].name }).click();
  await expect(page.getByTestId('pin-screen')).toBeVisible();
}
async function axe(page: Page, state: string) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(r.violations.map((v) => `${v.impact} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`), `axe @ ${state}`).toEqual([]);
}
async function target48(page: Page, selector: string, state: string) {
  const small = await page.$$eval(selector, (els) => els.map((el) => el.getBoundingClientRect()).filter((r) => r.width < 48 || r.height < 48).length);
  expect(small, `targets under 48 px @ ${state}`).toBe(0);
}
async function leaks(page: Page, pin: string) {
  const s = await page.evaluate(() => ({ local: JSON.stringify({ ...localStorage }), session: JSON.stringify({ ...sessionStorage }), cookie: document.cookie, url: location.href }));
  expect(s.local).toBe('{}');
  expect(s.session).toBe('{}');
  expect(s.cookie).toBe('');
  expect(s.url).not.toContain(pin);
  expect(s.url).toBe(`${BASE_URL}/`);
}

test('tiles, wrong PIN, right PIN: the till shows the operator; nothing is stored (ACs 4, 5, 7)', async ({ page }) => {
  const problems = watchAuth(page);
  await page.goto('/');
  await expect(page.getByTestId('staff-tile')).toHaveCount(3);
  await expect(page.getByTestId('tiles-screen')).not.toContainText(/manager|staff|role/i); // SA-5 (4): no role on the tile screen
  await axe(page, 'tiles');
  await target48(page, '[data-testid="staff-tile"]', 'tiles');

  await pickTile(page, 'manager');
  await expect(page.getByRole('heading', { name: 'Indtast PIN, Leder D.' })).toBeFocused();
  await axe(page, 'pin pad');
  await target48(page, '.pin-key', 'pin pad');
  await page.screenshot({ path: 'e2e-screens/signin-pad.png' });

  // masked: dots only, no <input> anywhere on the screen
  await page.getByTestId('pin-8').click();
  await page.getByTestId('pin-3').click();
  expect(await page.getByTestId('pin-dots').getAttribute('aria-label')).toBe('2 cifre indtastet');
  expect(await page.locator('input').count()).toBe(0);
  await expect(page.getByTestId('pin-screen')).not.toContainText('83');
  await page.getByTestId('pin-back').click();
  await page.getByTestId('pin-back').click();

  await typePin(page, '111122'); // wrong
  await expect(page.getByTestId('pin-message')).toHaveText('Forkert PIN');
  expect(await page.getByTestId('pin-dots').getAttribute('aria-label')).toBe('Ingen cifre indtastet'); // buffer cleared on refusal

  await typePin(page, STAFF.manager.pin);
  await expect(page.getByTestId('operator')).toHaveText('Leder D.');
  await expect(page.getByTestId('lock')).toHaveText('Lås');
  await expect(page.getByTestId('switch')).toHaveText('Skift medarbejder');
  await expect(page.getByRole('heading', { name: 'Kasse 1' })).toBeFocused();
  await leaks(page, STAFF.manager.pin);
  await page.screenshot({ path: 'e2e-screens/signin-till.png' });
  expect(unexpected(problems)).toEqual([]);
});

test('the PIN pad works from the keyboard (digits, Backspace, Enter, Escape)', async ({ page }) => {
  const problems = watchAuth(page);
  await page.goto('/');
  await pickTile(page, 'anna');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('tiles-screen')).toBeVisible();
  await pickTile(page, 'anna');
  await page.keyboard.type('48279');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('operator')).toHaveText('Anna D.');
  expect(unexpected(problems)).toEqual([]);
});

test('AC 1/2: sell as the manager, switch mid-order to Anna: the order persists and her sale carries her identity', async ({ page }) => {
  const problems = watchAuth(page);
  await page.goto('/');
  await resetRegister(page);
  await tile(page, 'Espresso').click();
  await expect(page.getByTestId('basket-line')).toHaveCount(1);

  await page.getByTestId('switch').click();
  await expect(page.getByTestId('tiles-screen')).toBeVisible();
  await expect(page.getByTestId('signin-notice')).toHaveText(''); // a deliberate switch is not "logged out"
  await signInAs(page, 'anna');
  await expect(page.getByTestId('basket-line')).toHaveCount(1);

  await page.getByTestId('tender-cash').click();
  await page.getByTestId('cash-given').fill('100');
  await page.getByTestId('commit').click();
  await expect(page.getByTestId('receipt')).toBeVisible();
  const annaClerk = /Ekspedient\s+(\S.*)/.exec((await page.getByTestId('receipt').textContent()) ?? '')?.[1];
  expect(annaClerk).toBeTruthy();
  await page.waitForTimeout(800);
  await page.getByTestId('next').click();

  await page.getByTestId('switch').click();
  await signInAs(page, 'manager');
  await tile(page, 'Espresso').click();
  await page.getByTestId('tender-cash').click();
  await page.getByTestId('cash-given').fill('100');
  await page.getByTestId('commit').click();
  await expect(page.getByTestId('receipt')).toBeVisible();
  const managerClerk = /Ekspedient\s+(\S.*)/.exec((await page.getByTestId('receipt').textContent()) ?? '')?.[1];
  expect(managerClerk).toBeTruthy();
  expect(managerClerk, 'the two sales are attributed to different employees').not.toBe(annaClerk);
  await page.waitForTimeout(800);
  await page.getByTestId('next').click();
  expect(unexpected(problems)).toEqual([]);
});

test('AC 3 / SA-6: idle -> the tile screen "Du er logget ud." with ZERO requests meanwhile; the order is still there', async ({ page }) => {
  const problems = watchAuth(page);
  await page.goto('/');
  await resetRegister(page);
  await tile(page, 'Espresso').click();
  await expect(page.getByTestId('basket-line')).toHaveCount(1);
  const requests: { url: string; auth: boolean }[] = [];
  page.on('request', (r) => requests.push({ url: new URL(r.url()).pathname, auth: 'authorization' in r.headers() }));
  await expect(page.getByTestId('tiles-screen')).toBeVisible({ timeout: 30_000 }); // 15 s server idle, mirrored on the client
  await expect(page.getByTestId('signin-notice')).toHaveText('Du er logget ud.');
  await page.screenshot({ path: 'e2e-screens/signin-idle.png' });
  // The only request since the last touch is the tile list the tile screen itself fetches: no bearer request, no poll.
  expect(requests.filter((r) => r.url !== '/api/staff/tiles')).toEqual([]);
  await signInAs(page, 'manager');
  await expect(page.getByTestId('basket-line')).toHaveCount(1);
  expect(unexpected(problems)).toEqual([]);
});

test('server 401 is the source of truth: another sign-in ends this session; the next tap shows the tiles and the order survives', async ({ page, request }) => {
  const problems = watchAuth(page, ['/api/order/lines']);
  await page.goto('/');
  await resetRegister(page);
  await tile(page, 'Espresso').click();
  await expect(page.getByTestId('basket-line')).toHaveCount(1);
  const tiles = (await (await request.get(`${BASE_URL}/api/staff/tiles`)).json()) as { tiles: { employeeId: string; displayName: string }[] };
  const anna = tiles.tiles.find((t) => t.displayName === STAFF.anna.name)!;
  const other = await request.post(`${BASE_URL}/api/session/sign-in`, { headers: { Origin: BASE_URL }, data: { employeeId: anna.employeeId, pin: STAFF.anna.pin } });
  expect(other.status()).toBe(200); // the register has one session: the page's is gone
  await tile(page, 'Espresso').click();
  await expect(page.getByTestId('tiles-screen')).toBeVisible();
  await expect(page.getByTestId('signin-notice')).toHaveText('Du er logget ud.');
  await signInAs(page, 'manager');
  await expect(page.getByTestId('basket-line')).toHaveCount(1); // untouched on the server
  expect(unexpected(problems)).toEqual([]);
});

test('Lås ends the session: the tiles show and the old bearer is refused', async ({ page }) => {
  const problems = watchAuth(page, ['/api/order']);
  await page.goto('/');
  await resetRegister(page);
  await page.getByTestId('lock').click();
  await expect(page.getByTestId('tiles-screen')).toBeVisible();
  const old = await apiGet<{ code?: string }>(page, '/api/order');
  expect(old.code).toBe('NOT_SIGNED_IN');
  await leaks(page, STAFF.manager.pin);
  expect(unexpected(problems)).toEqual([]);
});

test('AC 4: five wrong PINs -> "Låst til HH:MM", the pad is disabled even for the right PIN, and the tile says so', async ({ page }) => {
  const problems = watchAuth(page);
  await page.goto('/');
  await pickTile(page, 'bo');
  for (let i = 0; i < 5; i++) {
    await typePin(page, '000000');
    await expect(page.getByTestId('pin-message')).not.toHaveText('Logger ind …');
    await expect(page.getByTestId('pin-ok')).toBeVisible();
  }
  await expect(page.getByTestId('pin-message')).toHaveText(/^Låst til \d\d:\d\d$/);
  await expect(page.getByTestId('pin-8')).toHaveAttribute('aria-disabled', 'true');
  await page.getByTestId('pin-7').click({ force: true });
  expect(await page.getByTestId('pin-dots').getAttribute('aria-label')).toBe('Ingen cifre indtastet');
  await page.screenshot({ path: 'e2e-screens/signin-locked.png' });
  await page.getByTestId('pin-cancel').click();
  await expect(page.getByTestId('staff-tile').filter({ hasText: 'Bo D.' })).toContainText(/Låst til \d\d:\d\d/);
  expect(unexpected(problems)).toEqual([]);
});
