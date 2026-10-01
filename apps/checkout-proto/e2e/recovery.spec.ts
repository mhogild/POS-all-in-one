// AC-P12: the log autosaves to localStorage and can be recovered from the start screen; the
// end-of-session screen exports too.
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { SessionLog } from '../src/log/types';
import { assertSessionLogShape, startSession, tile } from './helpers';

test('a reload mid-session leaves an unexported log the start screen offers to export', async ({ page }) => {
  await startSession(page, { p: 'P05', v: 'B', b: 2 });
  await tile(page, 'Espresso');
  await page.locator('[data-log-id="tender:cash"]').click();
  await page.waitForTimeout(50);
  await page.reload();

  const recover = page.getByRole('button', { name: 'Eksportér forrige session' });
  await expect(recover).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download'), recover.click()]);
  expect(download.suggestedFilename()).toMatch(/^session-P05-B-b2-\d{8}T\d{4}\.json$/);
  const log = JSON.parse(readFileSync(await download.path(), 'utf8')) as SessionLog;
  assertSessionLogShape(log);
  expect(log.sequence).toEqual(['O6', 'O3', 'O9', 'O1', 'O10', 'O2', 'O8', 'O5', 'O7', 'O4']);
  expect(log.events.map((e) => e.type)).toEqual(expect.arrayContaining(['session.started', 'tap', 'line.added', 'tender.selected', 'log.exported']));
  await expect(recover).toHaveCount(0);
});

test('Afslut session ends the session and the end screen exports the log', async ({ page }) => {
  await startSession(page, { p: 'P06', v: 'A', b: 0 });
  await page.locator('[data-log-id="fac:menu"]').click();
  await page.locator('#fac-menu').getByRole('button', { name: 'Afslut session' }).click();
  await expect(page.getByText('Session afsluttet')).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Eksportér log (JSON)' }).click()]);
  const log = JSON.parse(readFileSync(await download.path(), 'utf8')) as SessionLog;
  assertSessionLogShape(log);
  expect(log.block).toBe(0);
  expect(log.sequence).toEqual([]);
  expect(log.endedAtT).not.toBeNull();
  expect(log.events.map((e) => e.type).slice(-2)).toEqual(['session.ended', 'log.exported']);
});
