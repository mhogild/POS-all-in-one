import { expect, type Page } from '@playwright/test';
import type { SessionLog } from '../src/log/types';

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

/** AC-P12: the exported file matches the SessionLog shape of §6.1. */
export function assertSessionLogShape(log: SessionLog) {
  expect(log.schema).toBe('checkout-proto.session-log/1');
  expect(log.appVersion).toMatch(/^\d+\.\d+\.\d+(\+[0-9a-f]+)?$/);
  expect(log.scriptId).toBe('counter-12/v1');
  expect(log.catalogueVersion).toBe('menu/v1');
  expect(log.participantCode).toMatch(/^P\d{2}$/);
  expect(['A', 'B']).toContain(log.variant);
  expect([0, 1, 2]).toContain(log.block);
  expect(Array.isArray(log.sequence)).toBe(true);
  expect(Object.keys(log.device).sort()).toEqual(['dpr', 'platform', 'touch', 'viewport']);
  expect(typeof log.device.viewport.w).toBe('number');
  expect(Number.isNaN(Date.parse(log.startedAtIso))).toBe(false);
  expect(JSON.stringify(log)).not.toMatch(/userAgent|Mozilla\//);
  let prev = { seq: -1, t: -Infinity };
  for (const e of log.events) {
    expect(e.seq).toBe(prev.seq + 1);
    expect(e.t).toBeGreaterThan(prev.t);
    expect(typeof e.type).toBe('string');
    expect(e.orderLabel === null || typeof e.orderLabel === 'string').toBe(true);
    prev = e;
  }
}
