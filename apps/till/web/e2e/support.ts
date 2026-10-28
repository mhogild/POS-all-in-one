// Shared e2e helpers (U-K5b). The till server keeps ONE order and ONE journal for the whole run, so every
// test starts by bringing the register back to an empty open order through the page's own origin.
import { expect, type Page } from '@playwright/test';
import { BASE_URL } from '../playwright.config';

export async function resetRegister(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const post = (path: string) =>
      fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() }, body: '{}' });
    const order = (await (await fetch('/api/order')).json()) as { status: string; lines: unknown[] };
    if (order.status === 'finalised') await post('/api/order/next');
    else if (order.lines.length > 0) {
      const r = await post('/api/order/clear');
      if (r.status === 409) await post('/api/order/next'); // recorded without a receipt (D-434)
    }
  });
  await page.reload();
  await expect(page.getByTestId('tile').first()).toBeVisible();
  await expect(page.getByTestId('basket-line')).toHaveCount(0);
}

/** Console errors, page errors, CSP violations and any request off this origin. */
export function watch(page: Page): string[] {
  const problems: string[] = [];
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
