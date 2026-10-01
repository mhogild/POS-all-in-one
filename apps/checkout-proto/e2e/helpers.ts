import { expect, type Page } from '@playwright/test';

export const VIEWPORTS = [
  { width: 1180, height: 820 },
  { width: 1024, height: 768 },
] as const;

export async function startSession(page: Page, opts: { p?: string; v: 'A' | 'B'; b: 0 | 1 | 2 }) {
  await page.goto(`/?p=${opts.p ?? 'P01'}&v=${opts.v}&b=${opts.b}`);
  await page.getByTestId('start').click();
  await expect(page.locator('.till')).toBeVisible();
}

export async function noPageScroll(page: Page) {
  const m = await page.evaluate(() => ({
    sh: document.documentElement.scrollHeight,
    sw: document.documentElement.scrollWidth,
    ih: window.innerHeight,
    iw: window.innerWidth,
    bsh: document.body.scrollHeight,
    bsw: document.body.scrollWidth,
  }));
  expect(m.sh, 'page scrollHeight').toBeLessThanOrEqual(m.ih);
  expect(m.sw, 'page scrollWidth').toBeLessThanOrEqual(m.iw);
  expect(m.bsh, 'body scrollHeight').toBeLessThanOrEqual(m.ih);
  expect(m.bsw, 'body scrollWidth').toBeLessThanOrEqual(m.iw);
}

/** The option column must show every option without hidden internal scrolling. */
export async function columnFits(page: Page) {
  const r = await page.evaluate(() => {
    const el = document.querySelector('.panel-body');
    return el ? { sh: el.scrollHeight, ch: el.clientHeight } : null;
  });
  if (r) expect(r.sh, 'option column body overflows').toBeLessThanOrEqual(r.ch + 1);
}

export async function tab(page: Page, label: string) {
  await page.locator('.tab', { hasText: label }).click();
}

export async function tile(page: Page, itemLabel: string) {
  await page.locator('[data-log-id^="tile:"]', { hasText: itemLabel }).first().click();
}

export async function chip(page: Page, text: string) {
  await page.locator('.chip', { hasText: text }).first().click();
}
