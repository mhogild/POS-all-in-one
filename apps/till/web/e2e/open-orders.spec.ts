// U-T9 (D-388): the open-order routes from a page in real Chromium: the browser's own Origin, the page's own bearer, over
// HTTP to the journal. There are no buttons for them yet (U-T10a), so the page's fetch makes the calls and the till's
// screen shows the order that is open.
import { createServer, type Server } from 'node:http';
import { expect, test, type Page } from '@playwright/test';
import { BASE_URL } from '../playwright.config';
import { apiGet, apiPost, resetRegister, watch } from './support';

interface Open { orderId: string; totalIncl: string; remainingIncl: string; lines: unknown[] }
interface List { count: number; orders: { orderId: string; label: string; parkedByName: string; takenIncl: string }[] }
const tile = (page: Page, name: string) => page.getByTestId('tile').filter({ hasText: name }).first();
/** UUID v7, as the till's own page will mint leg ids. */
const uuidv7 = (): string => {
  const ms = Date.now().toString(16).padStart(12, '0');
  const r = crypto.randomUUID();
  return `${ms.slice(0, 8)}-${ms.slice(8)}-7${r.slice(15, 18)}-${r.slice(19)}`;
};

test('park, list, resume, a part payment and the closing payment, from the page', async ({ page }) => {
  const problems = watch(page);
  await page.goto('/');
  await resetRegister(page);
  await tile(page, 'Espresso').click();
  await expect(page.getByTestId('basket-line')).toHaveCount(1);
  const first = await apiGet<Open>(page, '/api/order');

  expect((await apiPost(page, '/api/orders/park', { label: '5' })).status).toBe(200);
  const list = await apiGet<List>(page, '/api/orders');
  expect(list.orders).toMatchObject([{ orderId: first.orderId, label: '5', parkedByName: 'Leder D.', takenIncl: '0' }]);

  // The screen still shows the parked order: "Ryd ordre" for it is refused, and the screen turns to the open, empty one.
  await page.getByRole('button', { name: 'Ryd ordre' }).click();
  await expect(page.locator('.toast')).toContainText('Ordren på skærmen er ikke længere den');
  await expect(page.getByTestId('basket-line')).toHaveCount(0);
  expect((await apiGet<List>(page, '/api/orders')).count).toBe(1);
  expect(problems.splice(0).filter((p) => !p.includes('409'))).toEqual([]);   // the browser logs the refusal itself

  const resumed = await apiPost<Open>(page, `/api/orders/${first.orderId}/resume`);
  expect(resumed).toMatchObject({ status: 200, json: { orderId: first.orderId, lines: first.lines, remainingIncl: first.totalIncl } });
  const leg = (amount: unknown) => ({ orderId: first.orderId, legId: uuidv7(), target: { kind: 'order' }, amount, tender: { method: 'card-manual', confirmation: 'approved' } });
  const part = leg({ kind: 'amount', minor: '1000' });
  expect(await apiPost(page, '/api/order/legs', part)).toMatchObject({ status: 200, json: { status: 'taken' } });
  expect(await apiPost(page, '/api/order/legs', part)).toMatchObject({ status: 200, json: { status: 'taken', order: { remainingIncl: String(BigInt(first.totalIncl) - 1000n) } } });
  const done = await apiPost<{ sale: { totalIncl: string; receiptText: string } }>(page, '/api/order/legs', leg({ kind: 'remaining' }));
  expect(done).toMatchObject({ status: 200, json: { status: 'finalised', sale: { totalIncl: first.totalIncl } } });
  expect(done.json.sale.receiptText.match(/CARD_MANUAL/g), 'one receipt, both payments').toHaveLength(2);
  expect((await apiGet<List>(page, '/api/orders')).count).toBe(0);
  expect(problems).toEqual([]);
  await resetRegister(page);
});

test('a page on another origin cannot read the open orders or write to them', async ({ page }) => {
  await page.goto('/');
  const other: Server = createServer((_q, res) => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<!doctype html><title>other</title>'); });
  await new Promise<void>((r) => other.listen(0, '127.0.0.1', r));
  try {
    await page.goto(`http://127.0.0.1:${(other.address() as { port: number }).port}/`);
    const statuses: number[] = [];
    page.on('response', (r) => r.url().startsWith(`${BASE_URL}/api/`) && statuses.push(r.status()));
    const seen = await page.evaluate(async (base) => Promise.all([
      fetch(`${base}/api/orders`).then(() => 'read', () => 'blocked'),
      ...['orders/new', 'orders/park', 'order/legs'].map((p) => fetch(`${base}/api/${p}`, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain' }, body: '{}' }).then((r) => r.type, () => 'blocked')),
    ]), BASE_URL);
    expect(seen).toEqual(['blocked', 'opaque', 'opaque', 'opaque']);
    expect(statuses.filter((s) => s === 403), 'the three writes reached the guard').toHaveLength(3);
  } finally {
    await new Promise<void>((r) => other.close(() => r()));
  }
});
