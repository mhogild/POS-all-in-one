// AC-P22 rehearsal and AC-P12: one full scripted order (O4) end to end in each variant, through
// real clicks in a real browser, then export the log, validate it and score it.
// (The verifier repeats this independently; this is the engineer's own run, not the closing gate.)
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { MENU } from '../src/catalogue/menu';
import type { SessionLog } from '../src/log/types';
import { score } from '../src/scoring/score';
import { SCRIPT_KEY } from '../src/script/key';
import { VIEWPORTS, assertSessionLogShape, chip, startSession, tile } from './helpers';

for (const variant of ['A', 'B'] as const) {
  test(`O4 end to end in variant ${variant}: finalise, export, score = 0 discrepancies`, async ({ page }) => {
    await page.setViewportSize(VIEWPORTS[1]);
    await startSession(page, { p: variant === 'A' ? 'P01' : 'P02', v: variant, b: 1 });

    // Facilitator moves the label to O4 (◀ ▶ live inside the ⋯ menu).
    await page.locator('[data-log-id="fac:menu"]').click();
    for (let i = 0; i < 3; i++) await page.locator('[data-log-id="fac:next"]').click();
    await expect(page.getByTestId('menu-order-label')).toHaveText('Ordre O4');
    await page.keyboard.press('Escape');
    await expect(page.locator('#fac-menu')).toHaveCount(0);
    await expect(page.getByTestId('order-label')).toHaveText('Ordre O4');

    // "Jeg vil gerne have en flat white med havre og en ekstra shot, og gerne ekstra varm. Kort."
    await tile(page, 'Flat white');
    await chip(page, 'Havre');
    await chip(page, 'Ekstra shot');
    await chip(page, 'Ekstra varm');
    if (variant === 'A') await page.getByRole('button', { name: /Tilføj/ }).click();
    await expect(page.getByTestId('basket-line')).toHaveCount(1);
    await expect(page.getByTestId('basket-line')).toContainText('Havre · Ekstra shot · Ekstra varm');
    await expect(page.getByTestId('total')).toHaveText('60,00 kr');
    await expect(page.getByTestId('commit')).toHaveText('Vælg betaling');
    await page.locator('[data-log-id="tender:card"]').click();
    await expect(page.getByTestId('commit')).toHaveText('Afslut salg · 60,00 kr');
    await page.getByTestId('commit').click();

    await expect(page.getByTestId('final-head')).toContainText('Salg nr. 1001');
    await expect(page.getByText('Betalt: Kort')).toBeVisible();
    await page.waitForTimeout(200); // let the ≤150 ms header slide finish before the screenshot
    await page.screenshot({ path: `e2e-screens/o4-${variant}-locked.png` });

    // Export via ⋯ → Eksportér log (JSON).
    await page.locator('[data-log-id="fac:menu"]').click();
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#fac-menu').getByRole('button', { name: 'Eksportér log (JSON)' }).click()]);
    expect(download.suggestedFilename()).toMatch(new RegExp(`^session-P0${variant === 'A' ? 1 : 2}-${variant}-b1-\\d{8}T\\d{4}\\.json$`));
    const path = await download.path();
    const log = JSON.parse(readFileSync(path, 'utf8')) as SessionLog;
    assertSessionLogShape(log);
    expect(log.variant).toBe(variant);
    expect(log.events.at(-1)?.type).toBe('log.exported');
    expect(log.events.filter((e) => e.type === 'tap').length).toBeGreaterThanOrEqual(variant === 'A' ? 9 : 8);

    const result = score(log, SCRIPT_KEY, MENU);
    const o4 = result.orders.find((o) => o.label === 'O4');
    expect(o4).toMatchObject({ saleNo: 1001, hasDiscrepancy: false, discrepancies: [] });
    expect(o4?.durationMs).toBeGreaterThan(0);
  });
}
