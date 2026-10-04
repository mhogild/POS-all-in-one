// AC-P18: after the initial load, no request leaves the preview server's origin; nothing at all
// after the app has booted (no fonts, analytics, fetch, XHR or WebSocket).
import { expect, test } from '@playwright/test';
import { BASE_URL } from '../playwright.config';
import { chip, startSession, tile } from './helpers';

test('only same-origin assets on load; zero requests during a full session', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  const sockets: string[] = [];
  page.on('websocket', (ws) => sockets.push(ws.url()));

  await startSession(page, { v: 'A', b: 1 });
  await page.waitForLoadState('networkidle');
  for (const url of requests) expect(url.startsWith(BASE_URL) || url.startsWith('data:') || url.startsWith('blob:'), url).toBe(true);
  const atBoot = requests.length;

  await tile(page, 'Caffe latte');
  await chip(page, 'Stor');
  await page.getByRole('button', { name: /Tilføj/ }).click();
  await page.locator('[data-log-id="tender:card"]').click();
  await page.getByTestId('commit').click();
  await page.locator('[data-log-id="void:open"]').click();
  await page.getByRole('button', { name: 'Luk' }).click();
  await page.getByRole('button', { name: 'Næste ordre', exact: true }).click();
  await page.locator('[data-log-id="fac:menu"]').click();
  await Promise.all([page.waitForEvent('download'), page.locator('#fac-menu').getByRole('button', { name: 'Eksportér log (JSON)' }).click()]);
  await page.waitForTimeout(300);

  const after = requests.slice(atBoot).filter((u) => !u.startsWith('blob:'));
  expect(after).toEqual([]);
  expect(sockets).toEqual([]);
});
