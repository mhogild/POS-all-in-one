// AC-P19: axe-core (WCAG 2 A/AA) on every screen state, plus the computed-style checks axe does
// not make: body text >= 15 px and touch-action: manipulation.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { chip, startSession, tile } from './helpers';

async function axe(page: Page, state: string) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const summary = r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 4).join(', ')}`);
  expect(summary, state).toEqual([]);
}

test('axe: start, A building + sheet, B rail, finalised, void mock', async ({ page }) => {
  await page.goto('/?p=P01&v=A&b=1');
  await axe(page, 'start');
  await page.getByTestId('start').click();
  await axe(page, 'A empty');
  // The ⋯ facilitator popover: a labelled dialog with ordinary buttons (review r3 NIT).
  await page.locator('[data-log-id="fac:menu"]').click();
  await expect(page.getByRole('dialog', { name: 'Facilitatormenu' })).toBeVisible();
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.getByRole('menuitem')).toHaveCount(0);
  await axe(page, 'facilitator menu open');
  const best = await new AxeBuilder({ page }).withRules(['aria-required-children', 'aria-required-parent', 'aria-allowed-role', 'aria-dialog-name']).analyze();
  expect(best.violations.map((v) => v.id), 'facilitator menu ARIA').toEqual([]);
  await page.keyboard.press('Escape');
  await expect(page.locator('#fac-menu')).toHaveCount(0);
  await tile(page, 'Cappuccino');
  await chip(page, 'Havre');
  await axe(page, 'A sheet open');
  await page.getByRole('button', { name: /Tilføj/ }).click();
  await page.locator('[data-log-id="tender:card"]').click();
  await axe(page, 'A ready');
  await page.getByTestId('commit').click();
  await page.waitForTimeout(200);
  await axe(page, 'finalised');
  await page.locator('[data-log-id="void:open"]').click();
  await axe(page, 'void mock');

  await startSession(page, { p: 'P02', v: 'B', b: 1 });
  await page.locator('[data-log-id="tile:latte:seg:stor"]').click();
  await chip(page, 'Soja');
  await axe(page, 'B rail');
});

test('axe best practice: one main landmark and an h1 on the start screen and the till', async ({ page }) => {
  for (const state of ['start', 'till'] as const) {
    if (state === 'start') await page.goto('/?p=P01&v=B&b=1');
    else await page.getByTestId('start').click();
    const r = await new AxeBuilder({ page }).withRules(['landmark-one-main', 'page-has-heading-one', 'aria-prohibited-attr', 'landmark-unique']).analyze();
    expect(r.violations.map((v) => v.id), state).toEqual([]);
  }
  await page.locator('[data-log-id="tile:latte:seg:lille"]').click();
  const r = await new AxeBuilder({ page }).withRules(['aria-prohibited-attr']).analyze();
  expect(r.violations.map((v) => v.id), 'rail open').toEqual([]);
});

test('B: the default segment is drawn exactly like the other segment', async ({ page }) => {
  await startSession(page, { v: 'B', b: 1 });
  const styles = await page.$$eval('[data-log-id^="tile:latte:seg:"]', (els) =>
    els.map((e) => {
      const s = getComputedStyle(e);
      return [s.borderTopWidth, s.borderTopColor, s.backgroundColor, s.outlineStyle].join(' ');
    }),
  );
  expect(styles[0]).toBe(styles[1]);
});

test('readable text sizes and touch-action', async ({ page }) => {
  await startSession(page, { v: 'B', b: 1 });
  await page.locator('[data-log-id="tile:latte:seg:stor"]').click();
  const r = await page.evaluate(() => {
    const tooSmall: string[] = [];
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? '').trim().length > 0);
      if (!own) continue;
      const size = parseFloat(getComputedStyle(el).fontSize);
      // Body copy >= 15 px. Allowed smaller: the 13 px facilitator strip (§6.3), group headers,
      // chip price deltas, the max-hint, the badges/chips that are uppercase labels, and the 13 px
      // compact segments of long variant labels (Toast; accepted by the lane lead, verifier r3).
      const allowed = el.closest('.fac-label, .group-head, .chip-delta, .chip-tick, .badge-proto, .chip-registered, .void-badge, .seg-std, .segs.long');
      if (size < 15 && !allowed) tooSmall.push(`${el.className || el.tagName}: ${size}px "${(el.textContent ?? '').trim().slice(0, 20)}"`);
    }
    return { tooSmall, touch: getComputedStyle(document.body).touchAction };
  });
  expect(r.tooSmall).toEqual([]);
  expect(r.touch).toBe('manipulation');
});
