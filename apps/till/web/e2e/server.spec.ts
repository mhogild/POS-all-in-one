// AC-11 (U-K5b, D-388): the built till in real Chromium, through HTTP to the real checkout service on
// 127.0.0.1, at 1180 × 820 and 1024 × 768. O2 (stor latte, havremælk) paid in cash with change, and a
// manual-card sale; the locked state; the receipt on screen equals the stored rendered_receipt the server
// serves for that transaction; "Næste ordre". Then a page on ANOTHER origin tries to write, and is refused.
import { createServer, type Server } from 'node:http';
import { expect, test, type Page } from '@playwright/test';
import { BASE_URL } from '../playwright.config';
import { apiGet, resetRegister, saleNr, signInAs, trackBearer, watch } from './support';

const VIEWPORTS = [
  { width: 1180, height: 820 },
  { width: 1024, height: 768 },
] as const;

const tile = (page: Page, name: string) => page.getByTestId('tile').filter({ hasText: name }).first();
const chip = (page: Page, name: string) => page.locator('.chip', { hasText: name }).first();

interface Sale { nr: string; transactionId: string; receiptText: string; change: string | null }

/** Clicks "Afslut salg" and returns the sale from the server's own finalise response. */
async function commit(page: Page): Promise<Sale> {
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.url() === `${BASE_URL}/api/order/finalise` && r.request().method() === 'POST'),
    page.getByTestId('commit').click(),
  ]);
  expect(res.status()).toBe(200);
  const body = (await res.json()) as { status: string; order: { sale: Sale } };
  expect(body.status).toBe('finalised');
  return body.order.sale;
}

async function receiptMatchesStore(page: Page, sale: Sale) {
  const onScreen = (await page.getByTestId('receipt').textContent()) ?? '';
  const stored = (await apiGet<{ receiptText: string }>(page, `/api/receipts/${sale.transactionId}`)).receiptText;
  expect(onScreen).toBe(stored);
  expect(onScreen).toBe(sale.receiptText);
  expect(onScreen).toContain(`Bon-nr.     ${sale.nr}`);
}

async function next(page: Page) {
  await page.waitForTimeout(800); // past the D-432 arming window
  await page.getByTestId('next').click();
  await expect(page.getByTestId('final-head')).toHaveCount(0);
  await expect(page.getByTestId('basket-line')).toHaveCount(0);
}

for (const vp of VIEWPORTS) {
  test(`AC-11: O2 cash with change, then a manual-card sale, end to end over HTTP @ ${vp.width}x${vp.height}`, async ({ page }) => {
    const problems = watch(page);
    const csp: string[] = [];
    await page.exposeFunction('__cspViolation', (v: string) => csp.push(v));
    await page.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) => (window as unknown as { __cspViolation(v: string): void }).__cspViolation(`${e.violatedDirective} ${e.blockedURI}`)));
    await page.setViewportSize(vp);
    const nav = await page.goto('/');
    expect(nav!.headers()['content-security-policy']).toContain("connect-src 'self'");
    await resetRegister(page);

    // O2: "en stor latte med havremælk" — cash, 100 kr given.
    await tile(page, 'Caffè latte').click();
    await chip(page, 'Stor').click();
    await chip(page, 'Havre').click();
    await page.getByTestId('sheet-add').click();
    await expect(page.getByTestId('total')).toHaveText('53,00 kr');
    await page.getByTestId('tender-cash').click();
    await page.getByTestId('cash-given').fill('100');
    const cash = await commit(page);
    expect(await saleNr(page)).toBe(Number(cash.nr));
    await expect(page.getByTestId('locked-msg')).toBeVisible();
    await expect(page.getByTestId('change')).toHaveText('47,00 kr');
    expect(cash.change).toBe('4700');
    await receiptMatchesStore(page, cash);
    expect(cash.receiptText).toMatch(/Kontant \(CASH\) +53,00/);
    await tile(page, 'Espresso').click({ force: true }); // locked: changes nothing
    await expect(page.getByTestId('basket-line')).toHaveCount(1);
    await page.screenshot({ path: `e2e-screens/http-cash-${vp.width}.png` });
    await next(page);

    // Manual card: Americano + Bolle med smør; the terminal approved it.
    await tile(page, 'Americano').click();
    if (await page.getByTestId('sheet').isVisible()) await page.getByTestId('sheet-add').click();
    await page.locator('.tab', { hasText: 'Kage' }).click();
    await tile(page, 'Bolle med smør').click();
    await page.getByTestId('tender-card').click();
    await page.getByTestId('card-approved').check();
    const card = await commit(page);
    expect(Number(card.nr)).toBe(Number(cash.nr) + 1);
    await expect(page.getByTestId('final-block')).toContainText('Betalt: Kort');
    await expect(page.getByTestId('change')).toHaveCount(0);
    await receiptMatchesStore(page, card);
    expect(card.receiptText).toContain('CARD_MANUAL');
    await page.screenshot({ path: `e2e-screens/http-card-${vp.width}.png` });
    await next(page);

    expect(csp, 'CSP violations').toEqual([]);
    expect(problems).toEqual([]);
  });

  // BACKLOG B-4 / AC-11 as written: O8 — qty 3 with modifiers across 3 categories — is the second sale the
  // AC asks for. On the seed menu O8's shape is 3 × Caffè latte with Stor (Størrelse axis), Havre (Mælk) and
  // Vaniljesirup (Ekstra): three modifier categories, qty 3, paid cash (O8's tender in SESSION-KIT §4.5).
  test(`AC-11 (B-4): O8 — qty 3, modifiers across 3 categories, cash, end to end over HTTP @ ${vp.width}x${vp.height}`, async ({ page }) => {
    const problems = watch(page);
    await page.setViewportSize(vp);
    await page.goto('/');
    await resetRegister(page);

    await tile(page, 'Caffè latte').click();
    await chip(page, 'Stor').click();
    await chip(page, 'Havre').click();
    await chip(page, 'Vaniljesirup').click();
    await page.getByTestId('qty-inc').click();
    await page.getByTestId('qty-inc').click();
    await expect(page.getByTestId('sheet-add')).toHaveText('Tilføj · 174,00 kr'); // 3 × (48,00 + 5,00 + 5,00)
    await page.getByTestId('sheet-add').click();
    const line = page.getByTestId('basket-line');
    await expect(line).toHaveText(/3 × Caffè latte, Stor/);
    await expect(line).toHaveText(/Havre, Vaniljesirup/);
    await expect(line).toHaveText(/174,00 kr/);
    await expect(page.getByTestId('total')).toHaveText('174,00 kr');

    await page.getByTestId('tender-cash').click();
    await page.getByTestId('cash-given').fill('200');
    const sale = await commit(page);
    expect(await saleNr(page)).toBe(Number(sale.nr));
    await expect(page.getByTestId('locked-msg')).toBeVisible();
    await expect(page.getByTestId('change')).toHaveText('26,00 kr');
    expect(sale.change).toBe('2600');
    await receiptMatchesStore(page, sale);
    expect(sale.receiptText).toMatch(/Kontant \(CASH\) +174,00/);
    expect(sale.receiptText).toContain('3 stk'); // the qty survives onto the journalled receipt line
    expect(sale.receiptText).toContain('Havre');
    expect(sale.receiptText).toContain('Vaniljesirup');
    const fits = await page.getByTestId('receipt').evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
    expect(fits, 'the 40-column receipt fits its column').toBe(true);
    await page.screenshot({ path: `e2e-screens/http-o8-${vp.width}.png` });
    await next(page);
    expect(problems).toEqual([]);
  });
}

test('a page on another origin cannot write to the till', async ({ page }) => {
  trackBearer(page);
  const evil: Server = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><title>other origin</title>
<form id="f" method="POST" action="${BASE_URL}/api/order/clear" enctype="text/plain"><input name="{}" value=""></form>
<script>
window.results = {};
fetch('${BASE_URL}/api/order/lines', { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain' }, body: '{}' })
  .then((r) => (window.results.noCors = r.type), (e) => (window.results.noCors = 'error'));
fetch('${BASE_URL}/api/order/clear', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': '0123456789abcdef0123' }, body: '{}' })
  .then((r) => (window.results.cors = r.status), (e) => (window.results.cors = 'blocked'));
</script>`);
  });
  await new Promise<void>((r) => evil.listen(0, '127.0.0.1', r));
  const port = (evil.address() as { port: number }).port;
  try {
    // A line on the till first, so a successful foreign "clear" would show.
    await page.goto(BASE_URL);
    await resetRegister(page);
    await tile(page, 'Espresso').click();
    await expect(page.getByTestId('basket-line')).toHaveCount(1);
    const before = JSON.stringify(await apiGet(page, '/api/order'));

    const seen: { url: string; status: number; origin: string | undefined }[] = [];
    page.on('response', (r) => r.url().startsWith(`${BASE_URL}/api/`) && seen.push({ url: r.url(), status: r.status(), origin: r.request().headers()['origin'] }));
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.waitForFunction(() => {
      const r = (window as unknown as { results: Record<string, unknown> }).results;
      return r && 'noCors' in r && 'cors' in r;
    });
    const results = await page.evaluate(() => (window as unknown as { results: Record<string, unknown> }).results);
    expect(results['cors'], 'a JSON write from another origin is blocked by the browser').toBe('blocked');
    await Promise.all([page.waitForNavigation(), page.locator('#f').evaluate((f: HTMLFormElement) => f.submit())]);
    expect(await page.content()).toContain('FORBIDDEN');

    const posts = seen.filter((s) => !s.url.endsWith('/api/order'));
    expect(posts.length, 'the no-cors fetch and the form reached the server').toBeGreaterThanOrEqual(2);
    for (const s of posts) expect(s.status, `${s.url} from ${s.origin}`).toBe(403);

    await page.goto(BASE_URL); // a new page load holds no token: sign in again (D-884)
    await expect(page.getByTestId('staff-tile').first()).toBeVisible();
    await signInAs(page, 'manager');
    const after = JSON.stringify(await apiGet(page, '/api/order'));
    expect(after, 'nothing changed').toBe(before);
    await resetRegister(page);
  } finally {
    await new Promise<void>((r) => evil.close(() => r()));
  }
});
